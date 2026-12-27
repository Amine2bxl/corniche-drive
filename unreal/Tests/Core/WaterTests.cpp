// A car that falls into the sea.
#include "Check.h"
#include "TestHost.h"

#include <memory>

using namespace corniche;

namespace
{
/** Dropped into deep water, engine running. */
std::unique_ptr<TestHost> sea(const VehicleSpec& spec, Real height, Real forward)
{
	auto host = std::make_unique<TestHost>(spec);
	host->environment.seaLevel = 0.0;
	host->ground = [](const Vec3&) { return GroundSample(); };
	host->body.position = {0.0, 0.0, height + spec.cgHeight};
	host->body.velocity = {forward, 0.0, 0.0};
	return host;
}
/** Degrees by which the nose is below the tail. */
Real noseDown(const TestHost& host) { return -std::asin(clampReal(host.body.rotation.rotate({1, 0, 0}).z, -1.0, 1.0)) / kDeg; }
} // namespace

TEST("in the sea: the car floats at first, fills, and goes down engine first")
{
	for (const bool svj : {false, true})
	{
		const auto host = sea(svj ? makeSVJ() : makeRS6(), 1.0, 8.0);
		// Out of sight for good: the first plunge does not count, the car comes back up from it.
		Real gone = 0.0, stopped = 0.0;
		for (int second = 1; second <= 300 && (gone <= 0.0 || second < gone + 8.0); ++second)
		{
			host->run(1.0);
			if (stopped <= 0.0 && host->tele().engineRpm < 1.0) stopped = second;
			if (host->tele().underWater < 0.995) gone = 0.0;
			else if (gone <= 0.0) gone = second;
			if (second == 5 || second == 15 || (gone > 0.0 && second == static_cast<int>(gone) + 7))
				SHOW("%s after %3d s: %3.0f %% under water, %3.0f %% of the cabin full, nose %+.0f degrees down", host->car.specification().name, second, 100.0 * host->tele().underWater, 100.0 * host->tele().flooded, noseDown(*host));
			if (second == 5) EXPECT(host->tele().underWater < 0.9);
			EXPECT(isFinite(host->body.position) && isFinite(host->body.velocity));
		}
		SHOW("%s: out of sight after %.0f s, engine still after %.0f s", host->car.specification().name, gone, stopped);
		// Measured on real cars: one to six minutes for closed ones. The SVJ has a much smaller cabin for nearly the same weight.
		EXPECT(gone > (svj ? 10.0 : 45.0) && gone < 240.0);
		EXPECT(svj ? noseDown(*host) < 0.0 : noseDown(*host) > 0.0);
		EXPECT(host->tele().drowned && stopped > 0.0);
	}
}

TEST("into the sea at 300 km/h: the water stops the car and never throws it about")
{
	for (const Real height : {0.5, 30.0})
	{
		const auto host = sea(makeSVJ(), height, 300.0 / 3.6);
		Real energy = 1e30, worst = 0.0;
		for (int i = 0; i < 120 * 12; ++i)
		{
			host->step();
			const Vec3& v = host->body.velocity;
			const Vec3 w = host->body.rotation.unrotate(host->body.angularVelocity), &j = host->car.specification().inertia;
			const Real now = 0.5 * host->car.specification().mass * (dot(v, v) + 2.0 * kGravity * (host->body.position.z + 40.0)) + 0.5 * (j.x * w.x * w.x + j.y * w.y * w.y + j.z * w.z * w.z);
			worst = std::max(worst, now - energy);
			energy = std::min(energy, now);
			EXPECT(isFinite(v));
		}
		SHOW("from %.1f m: %.1f m/s after 12 s, the energy never climbed by more than %.0f kJ", height, length(host->body.velocity), worst / 1000.0);
		EXPECT(length(host->body.velocity) < 6.0);
	}
}

TEST("in the sea: the same fall whatever the physics tick")
{
	std::array<Vec3, 3> where;
	const std::array<Real, 3> rates{60.0, 120.0, 240.0};
	for (std::size_t i = 0; i < rates.size(); ++i)
	{
		const auto host = sea(makeRS6(), 6.0, 20.0);
		host->tick = 1.0 / rates[i];
		host->run(5.0);
		where[i] = host->body.position;
		SHOW("%3.0f Hz: %.2f m further, %.2f m high", rates[i], where[i].x, where[i].z);
	}
	EXPECT(length(where[0] - where[1]) < 0.35);
	EXPECT(length(where[2] - where[1]) < 0.35);
}

TEST("ignition: the starter turns the engine, it fires, runs up and settles")
{
	for (const bool svj : {false, true})
	{
		TestHost host(svj ? makeSVJ() : makeRS6());
		const Real idle = host.car.specification().engine.idleRpm;
		host.controls.brake = 1.0;
		host.controls.ignition = false;
		host.run(3.0);
		EXPECT(host.tele().engineRpm < 1.0 && !host.tele().engineRunning && host.tele().starter < 0.5);
		host.controls.ignition = true;
		host.run(0.4);
		const Real cranking = host.tele().engineRpm;
		EXPECT(cranking > 150.0 && cranking < 330.0 && host.tele().starter > 0.5);
		Real highest = 0.0;
		for (int i = 0; i < 480; ++i) { host.step(); highest = std::max(highest, host.tele().engineRpm); }
		SHOW("%s: starter %.0f rpm, up to %.0f, then %.0f rpm", host.car.specification().name, cranking, highest, host.tele().engineRpm);
		EXPECT(highest > 1.15 * idle && highest < 3.0 * idle);
		host.run(4.0);
		EXPECT_NEAR(host.tele().engineRpm, idle, 0.12 * idle);
		EXPECT(host.tele().engineRunning && host.tele().starter < 0.5);
	}
}
