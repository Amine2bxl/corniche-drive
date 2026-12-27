#include "Corniche/ProvingGround.h"

namespace corniche
{
void StraightRun::begin(const ChassisState& body)
{
	*this = StraightRun{};
	const Vec3 ahead = body.rotation.rotate({1.0, 0.0, 0.0});
	forward = normalized(Vec3{ahead.x, ahead.y, 0.0});
	start = last = body.position;
}

void StraightRun::drive(const ChassisState& body, const Telemetry& car, Real dt, Controls& controls)
{
	controls = Controls{};
	controls.selector = Selector::Drive;
	controls.mode = DriveMode::Track;
	clock += dt;
	const Vec3 gone = body.position - start;
	const Real way = dot(gone, forward), kmh = 3.6 * car.speed, side = dot(gone, cross(Vec3{0.0, 0.0, 1.0}, forward));
	// Between two ticks the moment is found in proportion: the result is finer than the tick.
	const auto moment = [&](Real before, Real now, Real wanted) { return clock - dt * (now > before ? saturate((now - wanted) / (now - before)) : 0.0); };
	// Holds the line like a driver who looks far ahead.
	const Vec3 ahead = body.rotation.rotate({1.0, 0.0, 0.0});
	const Real aside = dot(ahead, cross(Vec3{0.0, 0.0, 1.0}, forward));
	if (car.speed > 3.0) controls.steer = clampReal(-1.2 * aside - 0.02 * side, -0.15, 0.15);

	switch (phase)
	{
	case Phase::Settle:
		controls.brake = controls.throttle = 1.0;
		controls.launchControl = true;
		if (clock >= 2.0) { phase = Phase::Launch; clock = 0.0; start = body.position; }
		break;
	case Phase::Launch:
		controls.throttle = 1.0;
		controls.launchControl = true;
		found.drift = std::max(found.drift, std::abs(side));
		found.top = std::max(found.top, kmh);
		if (found.to100 == 0.0 && kmh >= 100.0) found.to100 = moment(lastSpeed, kmh, 100.0);
		if (found.to200 == 0.0 && kmh >= 200.0) found.to200 = moment(lastSpeed, kmh, 200.0);
		if (found.quarter == 0.0 && way >= 402.336) { found.quarter = moment(lastWay, way, 402.336); found.quarterSpeed = kmh; }
		if ((found.to200 > 0.0 && found.quarter > 0.0) || clock > 40.0) phase = Phase::Stop;
		break;
	case Phase::Stop:
		controls.brake = 1.0;
		found.drift = std::max(found.drift, std::abs(side));
		if (brakedAt < 0.0 && kmh <= 100.0) brakedAt = way - (lastSpeed > kmh ? (100.0 - kmh) / (lastSpeed - kmh) * (way - lastWay) : 0.0);
		if (car.speed < 0.05)
		{
			found.stop = way - brakedAt;
			found.finished = true;
			phase = Phase::Done;
		}
		break;
	case Phase::Done:
		controls.brake = 1.0;
		break;
	}
	lastSpeed = kmh;
	lastWay = phase == Phase::Launch && clock <= dt ? 0.0 : way;
}

void FlatBench::setup(const VehicleSpec& spec, Real tyreTemperature)
{
	car.setup(spec);
	state = car.place({0.0, 0.0, 0.0}, {0.0, 0.0, 1.0}, 0.0);
	car.setTyreTemperature(tyreTemperature);
	environment = Environment{};
}

void FlatBench::step(const Controls& controls, Real dt)
{
	std::array<GroundSample, kWheels> ground;
	for (int i = 0; i < kWheels; ++i)
	{
		const Vec3 above = car.wheelProbe(i, state).origin;
		GroundSample& g = ground[static_cast<std::size_t>(i)];
		g.hit = true;
		g.point = {above.x, above.y, 0.0};
	}
	const Vehicle::Wrench push = car.tick(state, controls, ground, environment, dt);
	const VehicleSpec& spec = car.specification();
	state.velocity += push.force * (dt / spec.mass);
	const Vec3 local = state.rotation.unrotate(push.torque);
	state.angularVelocity += state.rotation.rotate({local.x / spec.inertia.x, local.y / spec.inertia.y, local.z / spec.inertia.z}) * dt;
	state.position += state.velocity * dt;
	state.rotation = state.rotation.integrated(state.angularVelocity, dt);
}

StraightResult benchStraight(const VehicleSpec& spec, Real tyreTemperature, Real dt)
{
	FlatBench bench;
	bench.setup(spec, tyreTemperature);
	StraightRun run;
	run.begin(bench.body());
	Controls controls;
	for (Real t = 0.0; t < 90.0 && !run.result().finished; t += dt)
	{
		run.drive(bench.body(), bench.vehicle().telemetry(), dt, controls);
		bench.step(controls, dt);
	}
	return run.result();
}
} // namespace corniche
