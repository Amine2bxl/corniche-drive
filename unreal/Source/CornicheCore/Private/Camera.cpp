#include "Corniche/Camera.h"

namespace corniche
{
namespace
{
constexpr Vec3 kUp{0.0, 0.0, 1.0};

Real wrapped(Real angle) { return std::atan2(std::sin(angle), std::cos(angle)); }
Vec3 heading2(Real yaw) { return {std::cos(yaw), std::sin(yaw), 0.0}; }

/** Rotation that looks along `forward` with `up` as near to the top of the picture as possible. */
Quat looking(const Vec3& forward, const Vec3& up)
{
	const Vec3 x = normalized(forward, {1.0, 0.0, 0.0}), y = normalized(cross(up, x), {0.0, 1.0, 0.0}), z = cross(x, y);
	const Real trace = x.x + y.y + z.z;
	Quat q;
	if (trace > 0.0)
	{
		const Real s = 2.0 * std::sqrt(trace + 1.0);
		q = {0.25 * s, (y.z - z.y) / s, (z.x - x.z) / s, (x.y - y.x) / s};
	}
	else if (x.x > y.y && x.x > z.z)
	{
		const Real s = 2.0 * std::sqrt(1.0 + x.x - y.y - z.z);
		q = {(y.z - z.y) / s, 0.25 * s, (y.x + x.y) / s, (z.x + x.z) / s};
	}
	else if (y.y > z.z)
	{
		const Real s = 2.0 * std::sqrt(1.0 + y.y - x.x - z.z);
		q = {(z.x - x.z) / s, (y.x + x.y) / s, 0.25 * s, (z.y + y.z) / s};
	}
	else
	{
		const Real s = 2.0 * std::sqrt(1.0 + z.z - x.x - y.y);
		q = {(x.y - y.x) / s, (z.x + x.z) / s, (z.y + y.z) / s, 0.25 * s};
	}
	return q.normalizedQuat();
}

CameraSpec camerasFor(Real length, Real width, Real roof)
{
	CameraSpec s;
	s.length = length;
	s.width = width;
	s.roof = roof;
	return s;
}
} // namespace

Real Spring::follow(Real target, Real hertz, Real damping, Real dt)
{
	const Real w = kTwoPi * hertz, z = clampReal(damping, 0.05, 0.98), wd = w * std::sqrt(1.0 - z * z), decay = std::exp(-z * w * dt);
	const Real a = value - target, b = (speed + z * w * a) / wd, c = std::cos(wd * dt), s = std::sin(wd * dt);
	value = target + decay * (a * c + b * s);
	speed = decay * (speed * c - (w * w * a + z * w * speed) / wd * s);
	return value;
}

CameraSpec makeRS6Cameras()
{
	CameraSpec s = camerasFor(4.995, 1.951, 1.46);
	s.distance = 5.7; s.height = 1.72; s.aim = 1.02;
	// Places of Data/cars.json as the car pipeline seats them, from the point of the road between the axles: Tests/cars_test.py compares.
	s.eye = {-0.077, 0.372, 1.130}; s.gaze = {1.290, 0.355, 0.964};
	s.hood = {1.310, 0.0, 1.149}; s.front = {2.508, 0.0, 0.477}; s.rear = {-2.732, 0.0, 0.763};
	return s;
}

CameraSpec makeSVJCameras()
{
	CameraSpec s = camerasFor(4.943, 2.098, 1.136);
	s.distance = 5.2; s.height = 1.42; s.aim = 0.80;
	s.eye = {0.137, 0.378, 0.908}; s.gaze = {1.541, 0.356, 0.815};
	s.hood = {1.592, 0.0, 0.983}; s.front = {2.785, 0.0, 0.406}; s.rear = {-2.541, 0.0, 0.719};
	return s;
}

void CameraRig::aimAt(const Vec3& target, const Vec3& up) { pose.rotation = looking(target - pose.position, up); }

const CameraPose& CameraRig::update(const CameraInput& input, Real dt)
{
	pose.cut = restart;
	pose.inside = current == CameraView::Cockpit;
	if (restart)
	{
		push = heading = slope = height = fov = gaze = orbitDistance = stickTurn = stickTilt = Follower{};
		headX = headY = headZ = Spring{};
		wantedHeading = input.rotation.yaw();
		turn = tilt = 0.0;
		share = 1.0;
		restart = false;
	}
	lastDt = dt;
	clock += dt;

	const Real speed = length(input.velocity);
	stickTurn.follow(clampReal(input.stickX, -1.0, 1.0), 0.11, dt);
	stickTilt.follow(clampReal(input.stickY, -1.0, 1.0), 0.11, dt);
	turn -= input.dragX;
	tilt += input.dragY;
	untouched = input.dragX != 0.0 || input.dragY != 0.0 ? 0.0 : untouched + dt;
	// The mouse adds up and drifts back to straight ahead once left alone.
	if (current != CameraView::Orbit && untouched > (speed > 2.0 ? 1.3 : 6.0))
	{
		const Real back = std::exp(-3.4 * dt);
		turn = wrapped(turn) * back;
		tilt *= back;
	}
	push.follow(clampReal(input.acceleration.x / kGravity, -1.4, 1.4), 0.28, dt);

	switch (current)
	{
	case CameraView::Cockpit: cockpit(input, speed, dt); break;
	case CameraView::Hood:
	case CameraView::Front:
	case CameraView::Rear: mounted(input, speed); break;
	case CameraView::Orbit: orbit(input, dt); break;
	default: chase(input, speed, dt); break;
	}

	// Air and road that shake the lens: a few millimetres, only at speed.
	const Real shake = 0.0022 * smoothStep(35.0, 95.0, speed) * (current == CameraView::Orbit ? 0.0 : 1.0), t = clock * 38.0;
	if (shake > 0.0) pose.position += Vec3{0.0, 0.5 * shake * std::sin(t), shake * std::sin(1.31 * t + 2.0)};
	pose.verticalFov = fov.follow(pose.verticalFov, 0.17, dt);
	return pose;
}

void CameraRig::chase(const CameraInput& input, Real speed, Real dt)
{
	// Behind the way the car goes rather than the way it points: a slide shows its flank.
	const Vec3 own = input.rotation.unrotate(input.velocity);
	const Real yaw = input.rotation.yaw(), drift = std::atan2(own.y, std::max(1.0, std::abs(own.x))) * smoothStep(2.0, 6.0, speed) * signOf(own.x);
	const Real wanted = yaw + clampReal(drift, -0.6, 0.6) * 0.55;
	wantedHeading += wrapped(wanted - wantedHeading);
	const Real behind = heading.follow(wantedHeading, 1.0 / (5.5 + 0.06 * speed), dt);

	away = clampReal(away * std::exp(0.12 * input.zoom), 0.62, 2.4);
	tilt = clampReal(tilt, -0.9, 0.5);
	const Real view = behind - 2.6 * stickTurn.value + turn + (input.lookBack ? kPi : 0.0);
	const Real base = spec.distance * away, high = spec.height * mix(1.0, away, 0.7);
	const Real distance = base + push.value * (push.value > 0.0 ? 0.55 : 0.42) + 0.010 * speed;
	const Real climb = input.rotation.rotate({1.0, 0.0, 0.0}).z * std::cos(view - yaw);
	slope.follow(climb, 0.17, dt);
	const Real elevation = clampReal(std::atan2(high - spec.aim, base) - tilt - 0.55 * stickTilt.value - 0.9 * slope.value - 0.035 * std::max(0.0, -push.value), -0.05, 1.25);

	// The bumps of the road move the car in the picture, not the picture.
	const Real ground = height.follow(input.position.z, 0.09, dt);
	const Real ahead = 0.4 * (1.2 + 0.9 * smoothStep(8.0, 50.0, speed));
	const Vec3 target = Vec3{input.position.x, input.position.y, ground + spec.aim + 0.05 * push.value} + heading2(behind) * ahead;
	pose.pivot = Vec3{input.position.x, input.position.y, input.position.z} + kUp * (spec.roof + 0.15);
	pose.position = target - heading2(view) * (std::cos(elevation) * distance) + kUp * (std::sin(elevation) * distance);
	pose.verticalFov = mix(46.0, 60.0, smoothStep(10.0, 90.0, speed));
	aimAt(target, kUp);
}

void CameraRig::cockpit(const CameraInput& input, Real speed, Real dt)
{
	// The head hangs on a neck: it goes forward under braking, outwards in a bend, and looks where the road goes.
	const Vec3 felt = input.acceleration / kGravity;
	headX.follow(clampReal(-0.030 * felt.x, -0.05, 0.06), 1.5, 0.55, dt);
	headY.follow(clampReal(-0.024 * felt.y, -0.04, 0.04), 1.5, 0.55, dt);
	headZ.follow(clampReal(-0.012 * felt.z, -0.02, 0.02), 2.4, 0.45, dt);
	const Real bend = clampReal(5.0 * input.yawRate / std::max(4.0, speed), -0.30, 0.30) * smoothStep(1.0, 9.0, speed);
	gaze.follow(bend, 0.31, dt);

	turn = clampReal(turn, -2.5, 2.5);
	tilt = clampReal(tilt, -0.8, 0.6);
	const Real side = clampReal((input.lookBack ? 2.9 : gaze.value) - 1.9 * stickTurn.value + turn, -2.92, 2.92);
	const Real fall = (spec.gaze.z - spec.eye.z) / std::max(0.5, spec.gaze.x - spec.eye.x) * 0.85;
	const Real lift = clampReal(fall + 0.55 * stickTilt.value + tilt, -0.95, 0.65);
	const Real around = smoothStep(1.0, 2.4, std::abs(side)); // to look behind, the head comes to the middle of the car
	const Vec3 eye{spec.eye.x + headX.value + 0.06 * around, mix(spec.eye.y + headY.value, 0.16, around), spec.eye.z + headZ.value};
	const Vec3 up = normalized(input.rotation.rotate(kUp) * 0.65 + kUp * 0.35);
	pose.position = input.position + input.rotation.rotate(eye);
	pose.pivot = pose.position;
	pose.rotation = looking(input.rotation.rotate({std::cos(side), std::sin(side), lift}), up);
	pose.verticalFov = mix(54.0, 62.0, smoothStep(15.0, 85.0, speed));
}

void CameraRig::mounted(const CameraInput& input, Real speed)
{
	const Vec3 at = current == CameraView::Hood ? spec.hood : (current == CameraView::Front ? spec.front : spec.rear);
	tilt = clampReal(tilt, -0.5, 0.7);
	const Real side = (current == CameraView::Rear ? kPi : 0.0) + (input.lookBack ? kPi : 0.0) - 1.5 * stickTurn.value + turn;
	const Real lift = (current == CameraView::Hood ? -0.10 : -0.045) + 0.5 * stickTilt.value + tilt;
	pose.position = input.position + input.rotation.rotate(at);
	pose.pivot = pose.position;
	pose.rotation = looking(input.rotation.rotate({std::cos(side), std::sin(side), lift}), input.rotation.rotate(kUp));
	pose.verticalFov = mix(52.0, 66.0, smoothStep(15.0, 85.0, speed));
}

void CameraRig::orbit(const CameraInput& input, Real dt)
{
	orbitTurn += turn - 2.4 * stickTurn.value * dt;
	orbitTilt = clampReal(orbitTilt - tilt - 1.6 * stickTilt.value * dt, -0.03, 1.35);
	turn = tilt = 0.0;
	orbitAway = clampReal(orbitAway * std::exp(0.12 * input.zoom), 3.1, 15.0);
	const Real distance = orbitDistance.follow(orbitAway, 0.11, dt), yaw = input.rotation.yaw() + orbitTurn + (input.lookBack ? kPi : 0.0);
	const Vec3 target = input.position + kUp * (0.72 * spec.aim);
	pose.pivot = target;
	pose.position = target + heading2(yaw) * (std::cos(orbitTilt) * distance) + kUp * (std::sin(orbitTilt) * distance);
	pose.verticalFov = 40.0;
	aimAt(target, kUp);
}

const CameraPose& CameraRig::hold(Real clear)
{
	const Vec3 way = pose.position - pose.pivot;
	const Real distance = length(way);
	if (distance < 0.05) return pose;
	const Real free = clampReal(clear / distance, 0.05, 1.0);
	share = free < share ? free : share + (free - share) * (1.0 - std::exp(-4.5 * lastDt));
	pose.position = pose.pivot + way * share;
	return pose;
}
} // namespace corniche
