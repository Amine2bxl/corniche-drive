#include "Corniche/PoseHistory.h"

namespace corniche
{
void PoseHistory::clear()
{
	ring.clear();
	count = 0;
}

void PoseHistory::drain()
{
	ring.drain([this](const VisualState& state) { kept[count++ % kKept] = state; });
}

Real PoseHistory::newestTime()
{
	drain();
	return count ? back(0).time : -1.0;
}

bool PoseHistory::sample(Real time, VisualState& out, Real maxAhead)
{
	drain();
	if (count < 2) return false;
	// Walk back to the pair of snapshots around the wanted time.
	const unsigned oldest = std::min(count, kKept) - 1;
	unsigned age = 1;
	while (age < oldest && back(age).time > time) ++age;
	const VisualState& a = back(age);
	const VisualState& b = back(age - 1);
	const Real span = b.time - a.time;
	if (span <= 1e-9) { out = b; return true; }
	const Real t = clampReal((time - a.time) / span, 0.0, 1.0 + maxAhead / span);
	const Real inside = std::min(t, 1.0);

	out = b;
	out.time = a.time + t * span;
	out.position = a.position + (b.position - a.position) * t;
	out.velocity = a.velocity + (b.velocity - a.velocity) * inside;
	out.angularVelocity = a.angularVelocity + (b.angularVelocity - a.angularVelocity) * inside;
	// Shortest way between two rotations; the angle over one tick is small, so a normalised blend is exact enough (error below 1e-6 rad).
	const Real side = a.rotation.w * b.rotation.w + a.rotation.x * b.rotation.x + a.rotation.y * b.rotation.y + a.rotation.z * b.rotation.z < 0.0 ? -1.0 : 1.0;
	out.rotation = Quat{mix(a.rotation.w, side * b.rotation.w, t), mix(a.rotation.x, side * b.rotation.x, t), mix(a.rotation.y, side * b.rotation.y, t), mix(a.rotation.z, side * b.rotation.z, t)}.normalizedQuat();
	for (std::size_t i = 0; i < out.wheels.size(); ++i)
	{
		const VisualWheel &x = a.wheels[i], &y = b.wheels[i];
		VisualWheel& w = out.wheels[i];
		w.travel = mix(x.travel, y.travel, inside);
		w.steer = mix(x.steer, y.steer, inside);
		w.camber = mix(x.camber, y.camber, inside);
		w.deflection = mix(x.deflection, y.deflection, inside);
		w.spinSpeed = mix(x.spinSpeed, y.spinSpeed, inside);
		w.slidePower = mix(x.slidePower, y.slidePower, inside);
		w.slideSpeed = mix(x.slideSpeed, y.slideSpeed, inside);
		w.load = mix(x.load, y.load, inside);
		w.discTemperature = mix(x.discTemperature, y.discTemperature, inside);
		w.treadTemperature = mix(x.treadTemperature, y.treadTemperature, inside);
		if (x.grounded && y.grounded) w.contact = x.contact + (y.contact - x.contact) * t;
		// The angle grows without limit, so there is no jump at a full turn to hide.
		w.spin = mix(x.spin, y.spin, t);
	}
	out.engineRpm = mix(a.engineRpm, b.engineRpm, inside);
	out.engineLoad = mix(a.engineLoad, b.engineLoad, inside);
	out.boost = mix(a.boost, b.boost, inside);
	out.speed = mix(a.speed, b.speed, inside);
	out.steeringWheel = mix(a.steeringWheel, b.steeringWheel, inside);
	out.acceleration = a.acceleration + (b.acceleration - a.acceleration) * inside;
	out.underWater = mix(a.underWater, b.underWater, inside);
	out.splashPower = mix(a.splashPower, b.splashPower, inside);
	return true;
}

VisualState PoseHistory::capture(Real time, const ChassisState& body, const Telemetry& car, const VehicleSpec& spec)
{
	VisualState s;
	s.time = time;
	s.position = body.position;
	s.rotation = body.rotation;
	s.velocity = body.velocity;
	s.angularVelocity = body.angularVelocity;
	Real front = 0.0;
	for (std::size_t i = 0; i < s.wheels.size(); ++i)
	{
		const WheelTelemetry& t = car.wheels[i];
		s.wheels[i] = {t.travel, t.steer, t.camber, t.spin, t.spinSpeed, t.deflection, t.slidePower, t.slideSpeed, t.load, t.discTemperature, t.contactPoint, t.contactNormal, t.temperature, t.waterMm, t.surface, t.grounded};
		if (i < 2) front += 0.5 * t.steer;
	}
	s.engineRpm = car.engineRpm;
	s.engineLoad = car.engineLoad;
	s.boost = car.boost;
	s.speed = car.speed;
	s.acceleration = car.acceleration;
	s.steeringWheel = front * spec.steeringRatio;
	s.underWater = car.underWater;
	s.splashPower = car.splashPower;
	return s;
}

Vec3 centreOfMass(const VehicleSpec& spec) { return {-0.5 * (spec.axles[0].x + spec.axles[1].x), 0.0, spec.cgHeight}; }

WheelPose wheelPose(const VehicleSpec& spec, int wheel, const VisualWheel& shown)
{
	const AxleSpec& axle = spec.axleOf(wheel);
	const Real loadedRadius = axle.tyre.radius - spec.staticLoad(wheel) / axle.tyre.verticalStiffness;
	WheelPose pose;
	pose.position = {axle.x + centreOfMass(spec).x, sideOf(wheel) * 0.5 * axle.track, loadedRadius + shown.travel};
	pose.upright = Quat::fromAxisAngle({0, 0, 1}, shown.steer) * Quat::fromAxisAngle({1, 0, 0}, -shown.camber);
	pose.rotation = pose.upright * Quat::fromAxisAngle({0, 1, 0}, std::remainder(shown.spin, kTwoPi));
	return pose;
}
} // namespace corniche
