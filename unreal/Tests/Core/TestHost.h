// Stands in for the engine: owns the rigid body and integrates it the way Chaos does (semi-implicit Euler at the physics tick, gravity left to the core).
#pragma once

#include "Corniche/Vehicle.h"

#include <functional>

struct TestHost
{
	corniche::Vehicle car;
	corniche::ChassisState body;
	corniche::Controls controls;
	corniche::Environment environment;
	double time = 0.0;
	double tick = 1.0 / 120.0;
	/** Ground under a point. A flat dry road by default. */
	std::function<corniche::GroundSample(const corniche::Vec3&)> ground = [](const corniche::Vec3& p) {
		corniche::GroundSample g;
		g.hit = true;
		g.point = {p.x, p.y, 0.0};
		return g;
	};

	explicit TestHost(const corniche::VehicleSpec& spec)
	{
		car.setup(spec);
		body = car.place({0, 0, 0}, {0, 0, 1}, 0.0);
	}

	void step()
	{
		using namespace corniche;
		std::array<GroundSample, kWheels> samples;
		for (int i = 0; i < kWheels; ++i)
		{
			const Vehicle::Probe probe = car.wheelProbe(i, body);
			samples[static_cast<std::size_t>(i)] = ground(probe.origin);
		}
		const Vehicle::Wrench w = car.tick(body, controls, samples, environment, tick);
		const VehicleSpec& spec = car.specification();
		body.velocity += w.force * (tick / spec.mass);
		const Vec3 local = body.rotation.unrotate(w.torque);
		body.angularVelocity += body.rotation.rotate({local.x / spec.inertia.x, local.y / spec.inertia.y, local.z / spec.inertia.z}) * tick;
		body.position += body.velocity * tick;
		body.rotation = body.rotation.integrated(body.angularVelocity, tick);
		time += tick;
		controls.shiftUp = controls.shiftDown = false;
	}

	void run(double seconds) { const double end = time + seconds - 1e-9; while (time < end) step(); }
	const corniche::Telemetry& tele() const { return car.telemetry(); }
	double kmh() const { return car.telemetry().speed * 3.6; }
};
