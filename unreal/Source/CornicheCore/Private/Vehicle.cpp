#include "Corniche/Vehicle.h"

namespace corniche
{
namespace
{
constexpr std::size_t index(int i) { return static_cast<std::size_t>(i); }

Real latticeValue(long long ix, long long iy, unsigned seed)
{
	// Integer hash (xorshift multiply). Same result on every platform.
	unsigned long long h = static_cast<unsigned long long>(ix) * 0x9E3779B97F4A7C15ULL ^ static_cast<unsigned long long>(iy) * 0xC2B2AE3D27D4EB4FULL ^ (static_cast<unsigned long long>(seed) + 1ULL) * 0x165667B19E3779F9ULL;
	h ^= h >> 31;
	h *= 0xBF58476D1CE4E5B9ULL;
	h ^= h >> 29;
	return static_cast<Real>(h >> 11) * (2.0 / 9007199254740992.0) - 1.0;
}

Real smoothNoise(Real x, Real y, unsigned seed)
{
	const Real fx = std::floor(x), fy = std::floor(y);
	const auto ix = static_cast<long long>(fx), iy = static_cast<long long>(fy);
	const Real tx = x - fx, ty = y - fy;
	const Real sx = tx * tx * tx * (tx * (tx * 6.0 - 15.0) + 10.0), sy = ty * ty * ty * (ty * (ty * 6.0 - 15.0) + 10.0);
	return mix(mix(latticeValue(ix, iy, seed), latticeValue(ix + 1, iy, seed), sx), mix(latticeValue(ix, iy + 1, seed), latticeValue(ix + 1, iy + 1, seed), sx), sy);
}
} // namespace

Real roadUnevenness(Real x, Real y, Real rms)
{
	// ISO 8608: power density proportional to the wavelength squared, so the height of an octave grows with the square root of its wavelength.
	struct Octave { Real cell, weight; };
	// It stops where the laser survey of the road takes over: waves of about twenty metres (Pipeline/corniche_world/route.py).
	constexpr std::array<Octave, 5> kOctaves{{{0.22, 0.27}, {0.55, 0.43}, {1.40, 0.69}, {3.60, 1.10}, {7.00, 1.53}}};
	Real sum = 0.0;
	for (std::size_t i = 0; i < kOctaves.size(); ++i) sum += kOctaves[i].weight * smoothNoise(x / kOctaves[i].cell, y / kOctaves[i].cell, static_cast<unsigned>(i));
	return rms * 1.62 * sum;
}

void Vehicle::setup(const VehicleSpec& inSpec)
{
	spec = inSpec;
	drive.setup(spec);
	help.setup(spec);
	sea.setup(spec);
	reset(0.0);
}

Vec3 Vehicle::hubPosition(int wheel) const
{
	const AxleSpec& axle = spec.axleOf(wheel);
	const Real loadedRadius = axle.tyre.radius - spec.staticLoad(wheel) / axle.tyre.verticalStiffness;
	return {axle.x, sideOf(wheel) * 0.5 * axle.track, loadedRadius - spec.cgHeight};
}

void Vehicle::reset(Real speed)
{
	drive.reset(speed);
	help.reset();
	sea.reset();
	out = Telemetry{};
	rack = rearRack = aero = 0.0;
	launchLatched = false;
	lastAcceleration = {};
	for (int i = 0; i < kWheels; ++i)
	{
		WheelInternal& w = wheels[index(i)];
		const TyreState warm = w.tyre;
		w = WheelInternal{};
		w.springPreload = spec.staticLoad(i) - spec.axleOf(i).unsprungMass * kGravity;
		w.tyre.surfaceTemperature = warm.surfaceTemperature;
		w.tyre.bodyTemperature = warm.bodyTemperature;
	}
}

void Vehicle::setTyreTemperature(Real celsius)
{
	for (WheelInternal& w : wheels) w.tyre.surfaceTemperature = w.tyre.bodyTemperature = celsius;
}

ChassisState Vehicle::place(const Vec3& roadPoint, const Vec3& roadNormal, Real yaw, Real speed)
{
	reset(speed);
	ChassisState c;
	// Up along the road normal, heading as close as possible to the wanted yaw.
	const Vec3 up = normalized(roadNormal);
	const Vec3 heading{std::cos(yaw), std::sin(yaw), 0.0};
	const Vec3 forward = normalized(heading - up * dot(heading, up), {1.0, 0.0, 0.0});
	const Real pitch = -std::asin(clampReal(forward.z, -1.0, 1.0));
	const Real flatYaw = std::atan2(forward.y, forward.x);
	const Quat level = Quat::fromYawPitchRoll(flatYaw, pitch, 0.0);
	const Vec3 left = cross(up, forward);
	const Real roll = std::atan2(dot(left, level.rotate({0, 0, 1})), dot(left, level.rotate({0, 1, 0})));
	c.rotation = Quat::fromYawPitchRoll(flatYaw, pitch, roll);
	// The reference point sits between the axles; the centre of mass is ahead or behind it.
	c.position = roadPoint + up * spec.cgHeight;
	c.velocity = forward * speed;
	return c;
}

Vec3 Vehicle::inertiaTimes(const Quat& rotation, const Vec3& omega) const
{
	const Vec3 local = rotation.unrotate(omega);
	return rotation.rotate({local.x * spec.inertia.x, local.y * spec.inertia.y, local.z * spec.inertia.z});
}

Vehicle::Probe Vehicle::wheelProbe(int wheel, const ChassisState& chassis) const
{
	const AxleSpec& axle = spec.axleOf(wheel);
	const Vec3 up = chassis.rotation.rotate({0, 0, 1});
	Vec3 hub = hubPosition(wheel);
	hub.z += axle.bumpTravel;
	Probe p;
	p.origin = chassis.position + chassis.rotation.rotate(hub) + up * 0.45;
	p.direction = -up;
	p.length = 0.45 + axle.bumpTravel + axle.droopTravel + axle.tyre.radius + 0.35;
	p.radius = 0.35 * axle.tyre.width;
	return p;
}

void Vehicle::updateSteering(const Controls& c, Real speed, Real dt)
{
	// The driver's hands and the power steering turn the wheel at up to about 900 degrees per second.
	const Real lock = spec.axles[0].maxSteer * spec.steeringRatio;
	rack = approach(rack, clampReal(c.steer, -1.0, 1.0), dt * 900.0 * kDeg / std::max(1.0, lock));
	rearRack = approach(rearRack, rack * spec.rearSteerAt(speed), dt * 12.0 * kDeg);
}

Vehicle::Wrench Vehicle::tick(const ChassisState& chassis, const Controls& controls, const std::array<GroundSample, kWheels>& ground, const Environment& environment, Real dt)
{
	if (dt <= 0.0) return {};
	ChassisState body = chassis;
	const Vec3 up = body.rotation.rotate({0, 0, 1});
	// Each unsprung mass keeps the height it had in the world: the small difference between the host's integration and ours goes to the spring, not to the tyre.
	for (int i = 0; i < kWheels; ++i)
	{
		WheelInternal& w = wheels[index(i)];
		if (!w.hubKnown) continue;
		const Vec3 design = body.position + body.rotation.rotate(hubPosition(i));
		const Real travel = dot(w.hubWorld - design, up);
		if (std::abs(travel - w.travel) < 0.02) w.travel = travel;
	}

	// In the sea. A road under water is as wet as a road can be.
	const Vec3 level{0.0, 0.0, environment.seaLevel};
	const bool wet = sea.update(body.position - level, body.rotation, dt);
	std::array<GroundSample, kWheels> under = ground;
	if (wet)
		for (GroundSample& g : under) g.waterMm = std::max(g.waterMm, clampReal(1000.0 * (environment.seaLevel - g.point.z), 0.0, 20.0));
	out.splashPower = 0.0;

	const int count = std::clamp(static_cast<int>(std::ceil(dt * kInnerRate - 1e-6)), 1, 64);
	const Real h = dt / count;
	for (int k = 0; k < count; ++k)
	{
		Controls c = controls;
		// A request is an edge: it must reach the gearbox once.
		if (k > 0) c.shiftUp = c.shiftDown = false;
		substep(body, c, under, environment, wet, h);
	}
	out.substeps = count;
	out.splashPower /= count;
	out.underWater = sea.under();
	out.flooded = sea.inside();
	out.drowned = sea.drowned();

	for (int i = 0; i < kWheels; ++i)
	{
		WheelInternal& w = wheels[index(i)];
		Vec3 hub = hubPosition(i);
		hub.z += w.travel;
		w.hubWorld = body.position + body.rotation.rotate(hub);
		w.hubKnown = true;
	}

	Wrench wrench;
	wrench.force = (body.velocity - chassis.velocity) * (spec.mass / dt);
	wrench.torque = inertiaTimes(chassis.rotation, body.angularVelocity - chassis.angularVelocity) / dt;
	return wrench;
}

void Vehicle::substep(ChassisState& body, const Controls& controls, const std::array<GroundSample, kWheels>& ground, const Environment& environment, bool wet, Real dt)
{
	const Vec3 forward = body.rotation.rotate({1, 0, 0}), left = body.rotation.rotate({0, 1, 0}), up = body.rotation.rotate({0, 0, 1});
	const Real speed = dot(body.velocity, forward), sideSpeed = dot(body.velocity, left);
	updateSteering(controls, speed, dt);
	const auto mode = index(static_cast<int>(controls.mode));

	struct Contact
	{
		Vec3 axle, forward, left, normal, point, hubVelocity;
		Real load = 0.0, deflection = 0.0, camber = 0.0, vx = 0.0, vy = 0.0, rollingRadius = 0.35, steer = 0.0, soaked = 0.0;
		bool grounded = false;
	};
	std::array<Contact, kWheels> contacts;

	// 1. Wheel positions, tyre loads and speeds of the contact patches.
	const Real averageSteer = rack * spec.axles[0].maxSteer;
	for (int i = 0; i < kWheels; ++i)
	{
		const AxleSpec& axle = spec.axleOf(i);
		WheelInternal& w = wheels[index(i)];
		Contact& c = contacts[index(i)];
		const Real side = sideOf(i);

		Real steer = rearRack;
		if (isFront(i))
		{
			// 60 % Ackermann: the inner wheel turns more, not quite as much as pure rolling asks.
			const Real t = std::tan(averageSteer);
			const Real inner = std::atan(spec.wheelbase * t / (spec.wheelbase - side * 0.5 * axle.track * t));
			steer = mix(averageSteer, inner, 0.60);
		}
		steer -= side * (axle.toe + axle.bumpSteer * w.travel);
		steer += axle.rollSteerCompliance * w.tyre.fy * 0.001;
		// Conventional camber is negative when the top leans inwards; here positive means towards the left.
		const Real camber = side * (axle.camber + axle.camberGain * w.travel);
		const Vec3 axleLocal{-std::sin(steer) * std::cos(camber), std::cos(steer) * std::cos(camber), -std::sin(camber)};
		c.axle = body.rotation.rotate(axleLocal);
		c.steer = steer;
		out.wheels[index(i)].camber = camber;

		Vec3 hubLocal = hubPosition(i);
		hubLocal.z += w.travel;
		const Vec3 arm = body.rotation.rotate(hubLocal);
		const Vec3 hub = body.position + arm;
		c.hubVelocity = body.velocity + cross(body.angularVelocity, arm) + up * w.travelRate;
		c.normal = up;
		c.point = hub - up * axle.tyre.radius;
		c.forward = forward;
		c.left = left;
		if (wet) c.soaked = saturate(0.5 + 0.5 * (environment.seaLevel - hub.z) / axle.tyre.radius);

		const GroundSample& g = ground[index(i)];
		if (!g.hit) { w.roughness = 0.0; continue; }
		c.normal = normalized(g.normal);
		c.forward = normalized(cross(c.axle, c.normal), forward);
		c.left = cross(c.normal, c.forward);
		const Vec3 wheelUp = normalized(cross(c.forward, c.axle), up);
		const Real cosine = std::max(0.35, dot(wheelUp, c.normal));

		const Real unevenness = roughRoad ? roadUnevenness(hub.x, hub.y, surfaceProperties(g.surface).roughness) : 0.0;
		const Real unevennessRate = clampReal((unevenness - w.roughness) / dt, -1.2, 1.2);
		w.roughness = unevenness;
		const Real loadedRadius = (dot(hub - g.point, c.normal) - unevenness) / cosine;
		c.deflection = axle.tyre.radius - loadedRadius;
		c.vx = dot(c.hubVelocity, c.forward);
		c.rollingRadius = axle.tyre.radius - 0.30 * std::max(0.0, c.deflection);
		if (c.deflection <= 0.0) { c.deflection = 0.0; c.vy = dot(c.hubVelocity, c.left); continue; }

		c.grounded = true;
		const Real rate = unevennessRate - dot(c.hubVelocity, c.normal) / cosine;
		Real load = axle.tyre.verticalStiffness * c.deflection + axle.tyre.verticalDamping * rate;
		// The rim reaches the road once the sidewall is folded.
		load += 1.8e6 * std::max(0.0, c.deflection - 0.62 * axle.tyre.sidewall);
		c.load = clampReal(load, 0.0, 60000.0);
		c.point = hub - wheelUp * loadedRadius;
		const Vec3 patchVelocity = body.velocity + cross(body.angularVelocity, c.point - body.position) + up * w.travelRate;
		c.vx = dot(patchVelocity, c.forward);
		c.vy = dot(patchVelocity, c.left);
		c.camber = std::asin(clampReal(-dot(c.axle, c.normal), -1.0, 1.0));
	}

	// 2. Tyres.
	PowertrainState& train = drive.mutableState();
	for (int i = 0; i < kWheels; ++i)
	{
		const Contact& c = contacts[index(i)];
		TyreContact t;
		t.load = c.load;
		t.vx = c.vx;
		t.vy = c.vy;
		t.rollingSpeed = train.wheelSpeed[index(i)] * c.rollingRadius;
		t.camber = c.camber;
		t.surface = ground[index(i)].surface;
		t.waterMm = ground[index(i)].waterMm;
		Tyre::step(spec.axleOf(i).tyre, wheels[index(i)].tyre, t, dt);
	}

	// 3. Assists.
	AssistInput a;
	a.speed = speed;
	a.lateralSpeed = sideSpeed;
	a.yawRate = dot(body.angularVelocity, up);
	a.lateralAcceleration = lastAcceleration.y;
	a.steer = averageSteer - rearRack;
	Real gripSum = 0.0, loadSum = 1.0;
	for (int i = 0; i < kWheels; ++i)
	{
		const Contact& c = contacts[index(i)];
		a.rollingSpeed[index(i)] = train.wheelSpeed[index(i)] * c.rollingRadius;
		a.hubSpeed[index(i)] = c.vx;
		a.load[index(i)] = c.load;
		gripSum += wheels[index(i)].tyre.grip * c.load;
		loadSum += c.load;
	}
	a.grip = clampReal(gripSum / loadSum, 0.15, 1.6);
	a.throttle = controls.throttle;
	a.brake = controls.brake;
	a.handbrake = controls.handbrake;
	a.mode = controls.mode;
	a.stability = controls.stability;
	if (controls.launchControl && controls.throttle > 0.8 && controls.brake > 0.3 && std::abs(speed) < 0.5) launchLatched = true;
	if (controls.throttle < 0.8 || speed > 45.0) launchLatched = false;
	a.launch = launchLatched;
	a.gear = train.gear;
	const AssistOutput& assist = help.step(a, dt);

	// 4. Brakes and driveline.
	PowertrainInput p;
	p.throttle = controls.throttle;
	p.brakePedal = controls.brake;
	p.selector = controls.selector;
	p.shiftUp = controls.shiftUp;
	p.shiftDown = controls.shiftDown;
	p.mode = controls.mode;
	p.launchArmed = launchLatched;
	p.speed = speed;
	p.lateralAcceleration = lastAcceleration.y;
	p.torqueLimit = assist.torqueLimit;
	if (spec.speedLimit > 0.0) p.torqueLimit *= 1.0 - smoothStep(spec.speedLimit - 0.4, spec.speedLimit + 0.5, speed);
	p.declutch = assist.declutch;
	p.couplingShare = assist.couplingShare;
	p.vectoring = assist.vectoring;
	p.ignition = controls.ignition && !sea.drowned();
	for (int i = 0; i < kWheels; ++i)
	{
		const AxleSpec& axle = spec.axleOf(i);
		const WheelInternal& w = wheels[index(i)];
		const Contact& c = contacts[index(i)];
		// Pads: iron fades with heat, carbon ceramic needs some of it.
		const Real friction = axle.carbonCeramic ? mix(0.86, 1.0, smoothStep(20.0, 180.0, w.discTemperature)) * (1.0 - 0.25 * smoothStep(1000.0, 1300.0, w.discTemperature))
		                                         : mix(0.93, 1.0, smoothStep(20.0, 120.0, w.discTemperature)) * (1.0 - 0.45 * smoothStep(480.0, 820.0, w.discTemperature));
		p.brakeTorque[index(i)] = assist.pressure[index(i)] * axle.brakeTorque * friction;
		if (!isFront(i)) p.brakeTorque[index(i)] = std::max(p.brakeTorque[index(i)], 2600.0 * controls.handbrake);
		const Real drag = surfaceProperties(ground[index(i)].surface).drag + 0.0016 * std::min(4.0, ground[index(i)].waterMm);
		p.rollingTorque[index(i)] = (axle.tyre.rollingResistance * (1.0 + square(c.vx / 95.0)) + drag) * c.load * c.rollingRadius + 1.5;
		// A wheel that turns in the water stirs it: density times speed squared times radius to the fifth, and a factor for a rough disc.
		if (c.soaked > 0.0) p.rollingTorque[index(i)] += c.soaked * 0.5 * kSeaDensity * 0.05 * square(train.wheelSpeed[index(i)] * square(axle.tyre.radius)) * axle.tyre.radius;
		p.tyreTorque[index(i)] = -w.tyre.fx * (axle.tyre.radius - c.deflection);
	}
	drive.step(p, dt);

	// 5. Suspension, links, and everything that acts on the body.
	Vec3 sideForce{};                // forces across the suspension: carried by the whole mass
	Real verticalForce = 0.0;        // along the suspension: carried by the sprung mass
	Vec3 moment{};
	std::array<Real, kWheels> tyreAlong{}, bodyForce{};
	for (int i = 0; i < kWheels; ++i)
	{
		const AxleSpec& axle = spec.axleOf(i);
		WheelInternal& w = wheels[index(i)];
		const Contact& c = contacts[index(i)];
		const Real other = wheels[index(i ^ 1)].travel;

		Real spring = std::max(0.0, w.springPreload + axle.springRate * w.travel);
		const Real intoBump = w.travel - (axle.bumpTravel - 0.028), intoDroop = -(axle.droopTravel - 0.012) - w.travel;
		if (intoBump > 0.0) spring += 2.6e5 * intoBump + 1.7e7 * square(intoBump);
		if (intoDroop > 0.0) spring -= 1.5e5 * intoDroop + 6.0e6 * square(intoDroop);
		const Real antiRoll = axle.antiRollRate * (w.travel - other);

		const Real rate = w.travelRate;
		const Real base = (rate > 0.0 ? axle.bumpDamping : axle.reboundDamping) * spec.damperScale[mode];
		const Real pace = std::abs(rate);
		const Real damper = signOf(rate) * base * (pace < axle.damperKnee ? pace : axle.damperKnee + axle.damperHighSpeedShare * (pace - axle.damperKnee));

		// Links: part of the load transfer goes straight through them, without waiting for the springs.
		const Real fx = w.tyre.fx, fy = w.tyre.fy;
		const Real brakeForce = clampReal(-std::abs(train.brakeApplied[index(i)]) / axle.tyre.radius * signOf(c.vx), -std::abs(fx), std::abs(fx));
		const Real driveForce = fx - brakeForce;
		const Real end = isFront(i) ? -1.0 : 1.0;
		const Real side = sideOf(i);
		Real links = -side * fy * axle.rollCentre / (0.5 * axle.track) + end * (brakeForce * axle.antiBrake + driveForce * axle.antiDrive);
		links = clampReal(links, -0.8 * c.load - 200.0, 0.8 * c.load + 200.0);

		const Real onBody = spring + antiRoll + damper + links;
		const Vec3 tyre = c.forward * fx + c.left * fy + c.normal * c.load;
		const Real along = dot(tyre, up);
		const Vec3 rest = tyre - up * along;
		tyreAlong[index(i)] = along;
		bodyForce[index(i)] = onBody;

		sideForce += rest;
		verticalForce += onBody;
		moment += cross(c.point - body.position, rest + up * onBody);
		if (c.grounded) moment += c.normal * w.tyre.aligning;
		// Spinning parts give their change of momentum back to the body.
		moment -= c.axle * (axle.tyre.inertia * train.wheelAcceleration[index(i)]);
	}
	moment -= forward * (spec.engine.crankAxis * spec.engine.inertia * train.engineAcceleration);

	// Aerodynamics.
	const Vec3 air = body.velocity - environment.wind;
	const Real airForward = dot(air, forward), airSide = dot(air, left);
	const Real pressure = 0.5 * environment.airDensity * (square(airForward) + square(airSide));
	const AeroSpec& f = spec.aero;
	if (f.active)
	{
		// Flaps closed for braking and cornering, open on the straight and when pulling away.
		const bool open = speed > 19.0 && controls.brake < 0.05 && std::abs(lastAcceleration.y) < 3.5 && controls.throttle > 0.35;
		aero = approach(aero, open ? 1.0 : 0.0, dt / 0.35);
	}
	const Real dragArea = mix(f.dragArea, f.dragAreaOpen, aero);
	const Real downFront = pressure * mix(f.downforceFront, f.downforceFrontOpen, aero), downRear = pressure * mix(f.downforceRear, f.downforceRearOpen, aero);
	const Real airSpeed = std::max(0.1, std::sqrt(square(airForward) + square(airSide)));
	const Real slideAngle = std::atan2(airSide, std::max(1.0, std::abs(airForward)));
	const Real side = -pressure * f.sideArea * std::sin(slideAngle);
	const Vec3 dragVector = (forward * airForward + left * airSide) * (-pressure * dragArea / airSpeed);
	sideForce += dragVector + left * side;
	verticalForce -= downFront + downRear;
	const auto axleArm = [&](int axle) { return forward * spec.axles[index(axle)].x; };
	moment += cross(axleArm(0), up * -downFront) + cross(axleArm(1), up * -downRear) + up * (side * f.yawMomentArm);
	// Aero vectoring: the wing works harder on the side of the inner wheel.
	if (f.vectoring > 0.0) moment += forward * (-downRear * f.vectoring * clampReal(rack * 4.0, -1.0, 1.0) * (1.0 - aero) * 0.5 * spec.axles[1].track);

	// 6. Integration. The sprung mass carries what comes along the suspension, the whole mass the rest.
	const Vec3 weight{0.0, 0.0, -kGravity};
	Vec3 specific = sideForce / spec.mass + up * (verticalForce / spec.sprungMass());
	Vec3 turnTimes{1.0, 1.0, 1.0};
	if (wet)
	{
		// The sea carries, slows down, and moves along: the car is heavier with it.
		const Flotation::Load water = sea.load(body.position - Vec3{0.0, 0.0, environment.seaLevel}, body.rotation, body.velocity, body.angularVelocity);
		moment += water.moment;
		out.splashPower += water.power;
		const Vec3 pull = body.rotation.unrotate(specific + water.force / spec.mass + weight), &times = sea.heavier();
		specific = body.rotation.rotate({pull.x / times.x, pull.y / times.y, pull.z / times.z}) - weight;
		turnTimes = sea.stiffer();
	}
	const Vec3 acceleration = specific + weight;
	const Vec3 localOmega = body.rotation.unrotate(body.angularVelocity);
	const Vec3 localMomentum{localOmega.x * spec.inertia.x, localOmega.y * spec.inertia.y, localOmega.z * spec.inertia.z};
	const Vec3 localMoment = body.rotation.unrotate(moment) - cross(localOmega, localMomentum);
	const Vec3 localAlpha{localMoment.x / (spec.inertia.x * turnTimes.x), localMoment.y / (spec.inertia.y * turnTimes.y), localMoment.z / (spec.inertia.z * turnTimes.z)};
	const Vec3 alpha = body.rotation.rotate(localAlpha);

	for (int i = 0; i < kWheels; ++i)
	{
		const AxleSpec& axle = spec.axleOf(i);
		WheelInternal& w = wheels[index(i)];
		Vec3 hubLocal = hubPosition(i);
		hubLocal.z += w.travel;
		const Vec3 arm = body.rotation.rotate(hubLocal);
		const Real mount = dot(specific + cross(alpha, arm) + cross(body.angularVelocity, cross(body.angularVelocity, arm)), up);
		const Real wheel = (tyreAlong[index(i)] - bodyForce[index(i)]) / axle.unsprungMass;
		w.travelRate = clampReal(w.travelRate + dt * (wheel - mount), -9.0, 9.0);
		w.travel += dt * w.travelRate;
		const Real top = axle.bumpTravel + 0.015, bottom = -axle.droopTravel - 0.015;
		if (w.travel > top) { w.travel = top; w.travelRate = std::min(0.0, w.travelRate); }
		if (w.travel < bottom) { w.travel = bottom; w.travelRate = std::max(0.0, w.travelRate); }
	}
	body.velocity += acceleration * dt;
	body.angularVelocity += alpha * dt;
	body.position += body.velocity * dt;
	body.rotation = body.rotation.integrated(body.angularVelocity, dt);

	const Vec3 felt = body.rotation.unrotate(specific) - body.rotation.unrotate({0, 0, kGravity});
	lastAcceleration += (felt - lastAcceleration) * lagFactor(dt, 0.02);

	// 7. Heat, and what the rest of the game reads.
	Real power = 0.0, selfAlign = 0.0;
	out.absActive = false;
	for (int i = 0; i < kWheels; ++i)
	{
		const AxleSpec& axle = spec.axleOf(i);
		WheelInternal& w = wheels[index(i)];
		const Contact& c = contacts[index(i)];
		const Real spinSpeed = train.wheelSpeed[index(i)];
		w.spin += spinSpeed * dt;
		Tyre::stepTemperature(axle.tyre, w.tyre, c.vx, c.load, environment.airTemperature, environment.roadTemperature, std::max(ground[index(i)].waterMm, 2.0 * c.soaked), dt);

		const Real heat = 0.92 * std::abs(train.brakeApplied[index(i)] * spinSpeed);
		const Real kelvin = w.discTemperature + 273.15;
		const Real capacity = axle.discMass * (axle.carbonCeramic ? 760.0 + 0.55 * w.discTemperature : 470.0 + 0.30 * w.discTemperature);
		const Real cooling = axle.discArea * (9.0 + 3.4 * std::pow(std::abs(speed), 0.8)) * (1.0 + 0.8 * saturate(ground[index(i)].waterMm) + 60.0 * c.soaked) * (w.discTemperature - environment.airTemperature)
		                   + 0.8 * 5.67e-8 * axle.discArea * (square(square(kelvin)) - square(square(environment.airTemperature + 273.15)));
		w.discTemperature = clampReal(w.discTemperature + dt * (heat - cooling) / capacity, -40.0, 1500.0);

		WheelTelemetry& t = out.wheels[index(i)];
		t.travel = w.travel;
		t.steer = c.steer;
		t.spin = w.spin;
		t.spinSpeed = spinSpeed;
		t.load = c.load;
		t.deflection = c.deflection;
		t.fx = w.tyre.fx;
		t.fy = w.tyre.fy;
		t.slipRatio = w.tyre.kappa;
		t.slipAngle = std::atan(w.tyre.tanAlpha);
		t.saturation = w.tyre.saturation;
		t.slideSpeed = w.tyre.slideSpeed;
		t.slidePower = w.tyre.slidePower;
		t.temperature = w.tyre.surfaceTemperature;
		t.aquaplaning = w.tyre.aquaplaning;
		t.discTemperature = w.discTemperature;
		t.brakePressure = assist.pressure[index(i)];
		t.contactSpeed = c.vx;
		t.grounded = c.grounded;
		t.surface = ground[index(i)].surface;
		t.waterMm = ground[index(i)].waterMm;
		t.contactPoint = c.point;
		t.contactNormal = c.normal;
		out.absActive = out.absActive || assist.abs[index(i)];
		power += w.tyre.fx * c.vx;
		if (isFront(i)) selfAlign += w.tyre.aligning - axle.mechanicalTrail * w.tyre.fy;
	}
	out.speed = speed;
	out.lateralSpeed = sideSpeed;
	out.acceleration = lastAcceleration;
	out.yawRate = a.yawRate;
	out.engineRpm = drive.engineRpm();
	out.engineTorque = train.engineTorque;
	out.engineLoad = train.indicatedLoad;
	out.filling = train.charge;
	out.boost = train.boost;
	out.shaftTorque = train.shaftTorque;
	out.clutchTorque = train.clutchTorque;
	out.gear = train.gear;
	out.targetGear = train.targetGear;
	out.shifting = train.shifting;
	out.limiter = train.limiter;
	out.fuelCut = train.fuelCut;
	out.tractionActive = assist.traction;
	out.stabilityActive = assist.stability;
	out.steeringTorque += (selfAlign / spec.steeringRatio * 0.42 - out.steeringTorque) * lagFactor(dt, 0.008); // 0.42: what the power steering leaves to the driver
	out.activeAero = aero;
	out.downforce = downFront + downRear;
	out.drag = pressure * dragArea;
	out.powerAtWheels = power;
	out.engineRunning = train.running;
	out.starter = train.starter;
}
} // namespace corniche
