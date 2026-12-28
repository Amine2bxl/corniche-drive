#include "Corniche/Driver.h"

#include <utility>

namespace corniche
{
void DriverInput::apply(const RawInput& raw, const VehicleSpec& spec, const Telemetry& car, Real dt, Controls& controls)
{
	const Real speed = std::abs(car.speed);
	const Real lock = spec.axles[0].maxSteer;

	Real wanted = clampReal(raw.steer, -1.0, 1.0);
	if (raw.device == InputDevice::Wheel)
	{
		// A real steering wheel is taken as it is.
		steer = wanted;
	}
	else
	{
		if (raw.device == InputDevice::Pad)
		{
			const Real magnitude = std::abs(wanted);
			wanted = signOf(wanted) * std::pow(saturate((magnitude - 0.08) / 0.92), 1.55);
		}
		// A thumb covers the whole range of angles that still give grip at the present speed, and a little more. Beyond that the front only scrubs.
		const Real v2 = std::max(16.0, speed * speed);
		const Real grip = 1.05 * kGravity * std::max(0.4, spec.axles[0].tyre.gripY);
		const Real useful = std::min(lock, std::atan(spec.wheelbase * grip / v2) + 8.5 * kDeg);
		wanted *= useful / lock;

		// Help in a slide: turn towards the way the car is going.
		if (speed > 6.0)
		{
			const Real slide = std::atan2(car.lateralSpeed, speed);
			const Real beyond = slide - clampReal(slide, -3.0 * kDeg, 3.0 * kDeg);
			wanted = clampReal(wanted + raw.steeringHelp * beyond / lock, -1.0, 1.0);
		}
		const bool back = std::abs(wanted) < std::abs(steer) || wanted * steer < 0.0;
		const Real pace = raw.device == InputDevice::Keyboard ? mix(1.9, 0.75, smoothStep(8.0, 55.0, speed)) : mix(5.0, 2.4, smoothStep(8.0, 55.0, speed));
		steer = approach(steer, wanted, dt * pace * (back ? 1.7 : 1.0));
	}

	if (raw.device == InputDevice::Keyboard)
	{
		throttle = approach(throttle, saturate(raw.throttle), dt * (raw.throttle > throttle ? 3.2 : 7.0));
		brake = approach(brake, saturate(raw.brake), dt * (raw.brake > brake ? 4.0 : 9.0));
	}
	else
	{
		throttle = saturate((raw.throttle - 0.03) / 0.97);
		brake = saturate((raw.brake - 0.03) / 0.97);
	}
	controls.steer = steer;
	controls.throttle = throttle;
	controls.brake = brake;
	controls.handbrake = saturate(raw.handbrake);

	if (!raw.easyReverse || controls.selector == Selector::Neutral) return;
	const bool backwards = controls.selector == Selector::Reverse;
	const Real change = backwards ? raw.throttle : raw.brake, stay = backwards ? raw.brake : raw.throttle;
	held = speed < 0.7 && change > 0.3 && stay < 0.1 ? held + dt : 0.0;
	if (held > 0.35)
	{
		controls.selector = backwards ? Selector::Drive : Selector::Reverse;
		held = 0.0;
	}
	if (controls.selector == Selector::Reverse) std::swap(controls.throttle, controls.brake);
}

void Autopilot::plan(const Route& route, const AutopilotStyle& style, LinePoint* line)
{
	const int n = route.size();
	const auto at = [&](int i) -> Vec3 { const RoutePoint& p = route.sample(i); return p.position + p.left * static_cast<Real>(line[route.wrapIndex(i)].offset); };
	for (int i = 0; i < n; ++i) line[i].offset = static_cast<float>(style.lane * 0.5 * route.sample(i).width);

	// Line that bends least: each point in turn goes where a flexible strip through its four neighbours would put it, as far as the lane allows.
	for (int round = 0; round < 260; ++round)
		for (int i = 0; i < n; ++i)
		{
			if (!route.closed() && (i < 2 || i >= n - 2)) continue;
			const RoutePoint& p = route.sample(i);
			const Vec3 rest = ((at(i - 1) + at(i + 1)) * 4.0 - (at(i - 2) + at(i + 2))) / 6.0;
			const Real wanted = dot(rest - p.position, p.left), middle = style.lane * 0.5 * p.width;
			const Real now = static_cast<Real>(line[i].offset);
			line[i].offset = static_cast<float>(clampReal(now + 1.35 * (wanted - now), middle - style.freedom, middle + style.freedom));
		}

	for (int i = 0; i < n; ++i)
	{
		const Vec3 a = at(i - 3), b = at(i), c = at(i + 3), u = b - a, v = c - b;
		const Real run = 0.5 * (length(u) + length(v));
		line[i].curvature = run > 1e-6 ? static_cast<float>(std::atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y) / run) : 0.0f;
	}
	for (int i = 0; i < n; ++i)
	{
		// Positive when the road leans into the bend.
		const Real k = static_cast<Real>(line[i].curvature);
		const Real lean = -route.sample(i).left.z * signOf(k) * kGravity;
		line[i].speed = static_cast<float>(std::min(style.topSpeed, std::sqrt(std::max(1.5, style.lateral + lean) / std::max(1e-5, std::abs(k)))));
	}
	const auto step = [&](int i) { return std::max(0.1, std::abs(route.gap(route.sample(i).distance, route.sample(i + 1).distance))); };
	const auto squared = [&](int i) { return square(static_cast<Real>(line[route.wrapIndex(i)].speed)); };
	const int turns = route.closed() ? 2 : 1;
	// Braking and turning share the grip: what a bend takes is not available to the pedals.
	const auto share = [&](int i) { const Real use = saturate(squared(i) * std::abs(static_cast<Real>(line[i].curvature)) / style.lateral); return std::sqrt(std::max(0.08, 1.0 - use * use)); };
	for (int k = turns * n - 2; k >= 0; --k)
	{
		const int i = route.wrapIndex(k), next = route.wrapIndex(k + 1);
		const Real slope = route.sample(i).tangent.z * kGravity;
		line[i].speed = std::min(line[i].speed, static_cast<float>(std::sqrt(squared(next) + 2.0 * std::max(1.0, style.braking * share(next) + slope) * step(i))));
	}
	for (int k = 0; k < turns * n - 1; ++k)
	{
		const int i = route.wrapIndex(k), next = route.wrapIndex(k + 1);
		const Real slope = route.sample(i).tangent.z * kGravity;
		line[next].speed = std::min(line[next].speed, static_cast<float>(std::sqrt(squared(i) + 2.0 * std::max(0.6, style.accelerating * share(i) - slope) * step(i))));
	}
}

void Autopilot::begin(const Route& inRoute, const LinePoint* inLine, const AutopilotStyle& inStyle)
{
	route = inRoute;
	line = inLine;
	style = inStyle;
	place = {};
	hint = -1;
	covered = target = offLine = speedIntegral = lastPedal = wheel = 0.0;
	allowed = 1.0e3;
}

LinePoint Autopilot::lineAt(Real distance) const
{
	const Real d = route.wrapDistance(distance);
	int i = std::clamp(static_cast<int>(d / route.length() * route.size()), 0, route.size() - 1);
	while (i > 0 && route.sample(i).distance > d) --i;
	while (i + 1 < route.size() && route.sample(i + 1).distance <= d) ++i;
	const int next = route.wrapIndex(i + 1);
	const Real run = std::abs(route.gap(route.sample(i).distance, route.sample(next).distance));
	const auto t = static_cast<float>(run > 1e-6 ? saturate((d - route.sample(i).distance) / run) : 0.0);
	const LinePoint &a = line[i], &b = line[next];
	return {a.offset + (b.offset - a.offset) * t, a.curvature + (b.curvature - a.curvature) * t, a.speed + (b.speed - a.speed) * t};
}

void Autopilot::drive(const VehicleSpec& spec, const ChassisState& body, const Telemetry& car, Real dt, Controls& controls)
{
	if (!route.valid() || line == nullptr) return;
	const Real before = place.distance;
	const bool first = hint < 0;
	place = route.project(body.position, hint);
	hint = place.index;
	if (!first) covered += route.gap(before, place.distance);

	const Real speed = std::max(1.0, car.speed);
	const RoutePoint here = route.at(place.distance);
	offLine = place.lateral - static_cast<Real>(lineAt(place.distance).offset);

	// Steering: the bend under the rear axle, which is what the front wheels bend the path of, taken ahead by the time the car needs to answer;
	// plus what brings position and direction of travel back to the line without swinging past it.
	const Real curvature = static_cast<Real>(lineAt(place.distance + 0.17 * speed + spec.axles[1].x).curvature);
	const Real drift = static_cast<Real>(lineAt(place.distance + 1.5).offset - lineAt(place.distance - 1.5).offset) / 3.0;
	const Vec3 heading = body.rotation.rotate({1, 0, 0});
	const Vec3 course = car.speed > 2.0 ? normalized(body.velocity, heading) : heading;
	const Real courseError = std::atan2(dot(course, here.left), std::max(0.05, dot(course, here.tangent))) - std::atan(drift);
	const Real reach = 2.8 + 0.38 * speed; // metres over which an error is taken back
	const Real wantedCurvature = curvature - offLine / square(reach) - 1.9 * courseError / reach;
	const Real lateral = wantedCurvature * speed * speed;
	Real angle = std::atan(wantedCurvature * spec.wheelbase) + 0.0011 * lateral;
	angle += 0.05 * (wantedCurvature * speed - car.yawRate);
	const Real authority = spec.axles[0].maxSteer - spec.rearSteerAt(speed);
	wheel += (clampReal(angle / authority, -1.0, 1.0) - wheel) * lagFactor(dt, 0.035);
	controls.steer = wheel;

	// Speed: the plan a moment ahead, to make up for the lag of engine and brakes.
	const LinePoint now = lineAt(place.distance + 0.25 * speed), later = lineAt(place.distance + 0.25 * speed + 6.0);
	target = std::min(static_cast<Real>(now.speed), allowed);
	const Real plan = (square(std::min(static_cast<Real>(later.speed), allowed)) - square(target)) / 12.0;
	const Real error = target - car.speed;
	speedIntegral = clampReal(speedIntegral + (0.30 * error - 0.25 * speedIntegral) * dt, -0.6, 0.6);
	Real wanted = clampReal(plan, -style.braking, style.accelerating) + 1.8 * error + speedIntegral + here.tangent.z * kGravity + 0.0006 * speed * speed;
	// Behind somebody who stands, the foot stays on the brake: the gearbox creeps and the road slopes.
	if (target < 0.3 && car.speed < 1.0) wanted = std::min(wanted, -3.0);

	// One pedal at a time, with a dead band so that they do not fight each other.
	Real pedal = 0.0;
	if (wanted > 0.15)
	{
		const auto gear = static_cast<std::size_t>(std::clamp(car.gear, 1, spec.gearbox.gears) - 1);
		pedal = saturate(wanted * spec.mass * spec.axles[1].tyre.radius / (0.75 * spec.engine.fullTorque.maximum() * std::max(3.0, spec.gearbox.finalDrive * spec.gearbox.ratios[gear])));
	}
	else if (wanted < -0.7) pedal = -saturate(-(wanted + 0.5) / 13.0);
	lastPedal = approach(lastPedal, pedal, dt * (pedal < lastPedal ? 8.0 : 3.0));
	controls.throttle = std::max(0.0, lastPedal);
	controls.brake = lastPedal < 0.0 ? std::pow(-lastPedal, 0.85) : 0.0;
	controls.handbrake = 0.0;
	controls.selector = Selector::Drive;
}
} // namespace corniche
