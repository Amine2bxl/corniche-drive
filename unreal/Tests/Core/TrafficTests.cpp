// The other cars, on the real road: what their drivers do, whatever the frame rate, and what happens when somebody runs into them.
#include "Check.h"
#include "RoadHost.h"

#include "Corniche/Traffic.h"

#include <memory>

using namespace corniche;

namespace
{
const RoadData& theRoad()
{
	static RoadData road;
	static const bool loaded = road.load();
	if (!loaded) check::fail(__FILE__, __LINE__, "Data/route.bin");
	return road;
}

TrafficPlayer driver(const Route& route, Real distance, Real lateral, Real along)
{
	TrafficPlayer player;
	player.place.distance = route.wrapDistance(distance);
	player.place.lateral = lateral;
	player.along = along;
	return player;
}

std::unique_ptr<Traffic> traffic(unsigned seed = 77)
{
	auto made = std::make_unique<Traffic>();
	made->setup(theRoad().route, seed);
	return made;
}

/** The smallest room between two cars of one lane, middle to middle. */
Real tightest(const Traffic& all, const Route& route)
{
	Real least = 1.0e4;
	for (int i = 0; i < Traffic::kMost; ++i)
		for (int j = 0; j < i; ++j)
		{
			const TrafficCar &a = all.car(i), &b = all.car(j);
			if (a.on && b.on && a.direction == b.direction) least = std::min(least, std::abs(route.gap(a.distance, b.distance)));
		}
	return least;
}
} // namespace

TEST("Traffic: a lap keeps to the right, never faster than the bends allow, never into each other")
{
	const Route& route = theRoad().route;
	const auto all = traffic();
	const Real dt = 1.0 / 60.0;
	Real at = 0.0, least = 1.0e4, worstSide = 0.0, worstPull = 0.0, worstJump = 0.0, steepest = 0.0, fewest = Traffic::kMost;
	std::array<Vec3, Traffic::kMost> before{};
	std::array<unsigned, Traffic::kMost> placed{};
	Real nearestBirth = 1.0e4;
	for (int frame = 0; at < route.length(); ++frame)
	{
		at += 20.0 * dt;
		all->update(driver(route, at, -1.7, 20.0), dt);
		if (frame > 600) fewest = std::min(fewest, static_cast<Real>(all->shown()));
		least = std::min(least, tightest(*all, route));
		for (int i = 0; i < Traffic::kMost; ++i)
		{
			const auto k = static_cast<std::size_t>(i);
			const TrafficCar& one = all->car(i);
			if (!one.on) { placed[k] = one.placed; continue; }
			const RoutePoint road = route.at(one.distance);
			worstSide = std::max(worstSide, std::abs(one.lateral + one.direction * Traffic::kLane));
			worstPull = std::max(worstPull, one.speed * one.speed * std::abs(road.curvature));
			EXPECT(isFinite(one.position) && one.speed >= 0.0 && one.brake >= 0.0 && one.brake <= 1.0);
			// The nose points where the car goes, and the wheels are on the road.
			if (frame % 37 == 0)
			{
				EXPECT(dot(one.rotation.rotate({1, 0, 0}), road.tangent * one.direction) > 0.9);
				EXPECT(dot(one.rotation.rotate({0, 0, 1}), normalized(cross(road.tangent, road.left))) > 0.99);
				steepest = std::max(steepest, std::abs(dot(one.position - road.position, normalized(cross(road.tangent, road.left)))));
			}
			if (placed[k] == one.placed) worstJump = std::max(worstJump, length(one.position - before[k]) - one.speed * dt);
			else if (frame > 0) nearestBirth = std::min(nearestBirth, std::abs(route.gap(one.distance, at)));
			placed[k] = one.placed;
			before[k] = one.position;
		}
	}
	SHOW("closest %.1f m, off the lane %.2f m, %.1f m/s2 in bends, jump %.3f m, off the surface %.2f m, born %.0f m away, at least %.0f cars", least, worstSide, worstPull, worstJump, steepest, nearestBirth, fewest);
	EXPECT(least > 5.5);
	EXPECT(worstSide <= 0.181);
	EXPECT(worstPull < 6.0);
	EXPECT(worstJump < 0.10);
	EXPECT(steepest < 0.12);
	EXPECT(nearestBirth > 320.0);
	EXPECT(fewest >= 15);
}

TEST("Traffic: they stop behind a player who stands, from both sides when the player is in the middle")
{
	const Route& route = theRoad().route;
	for (const Real lateral : {-1.7, 1.7, 0.0})
	{
		const auto all = traffic();
		const TrafficPlayer player = driver(route, 5000.0, lateral, 0.0);
		Real least = 1.0e4;
		int behind = 0;
		for (int frame = 0; frame < 60 * 90; ++frame)
		{
			all->update(player, 1.0 / 60.0);
			for (int i = 0; i < Traffic::kMost; ++i)
			{
				const TrafficCar& one = all->car(i);
				if (!one.on || std::abs(one.lateral - lateral) > 2.1) continue;
				least = std::min(least, std::abs(route.gap(one.distance, 5000.0)));
			}
		}
		for (int i = 0; i < Traffic::kMost; ++i) behind += all->car(i).on && all->car(i).speed < 0.2 ? 1 : 0;
		SHOW("player at %.1f m: the nearest stops %.1f m away, %d stand", lateral, least, behind);
		EXPECT(least > 6.0 && least < 12.0);
		EXPECT(behind >= 3);
	}
}

TEST("Traffic: the same at any frame rate, and the same again")
{
	const Route& route = theRoad().route;
	const auto after = [&](int rate) {
		auto all = traffic();
		for (int frame = 0; frame < 12 * rate; ++frame) all->update(driver(route, 9000.0 + 15.0 * (frame + 1) / rate, -1.7, 15.0), 1.0 / rate);
		return all;
	};
	const auto usual = after(60), again = after(60);
	for (const int rate : {30, 144, 240})
	{
		const auto other = after(rate);
		Real worst = 0.0;
		int same = 0;
		for (int i = 0; i < Traffic::kMost; ++i)
		{
			EXPECT(length(usual->car(i).position - again->car(i).position) == 0.0);
			// A car that has just been put somewhere else is another car.
			if (!usual->car(i).on || !other->car(i).on || usual->car(i).placed != other->car(i).placed || usual->car(i).placed != 1) continue;
			worst = std::max(worst, length(usual->car(i).position - other->car(i).position));
			++same;
		}
		SHOW("%d pictures per second: %.2f m apart after 12 s, %d cars", rate, worst, same);
		EXPECT(same >= 10);
		EXPECT(worst < 1.0);
	}
}

TEST("Traffic: a struck car is left to the engine, then drives on; a wreck stays while somebody can see it")
{
	const Route& route = theRoad().route;
	const auto all = traffic();
	const TrafficPlayer player = driver(route, 5000.0, -1.7, 0.0);
	all->update(player, 1.0 / 60.0);
	int hit = -1;
	for (int i = 0; i < Traffic::kMost; ++i)
		if (all->car(i).on && std::abs(route.gap(all->car(i).distance, 5000.0)) < 160.0) hit = i;
	EXPECT(hit >= 0);
	if (hit < 0) return;
	const TrafficCar was = all->car(hit);
	const Vec3 nose = was.rotation.rotate({1.0, 0.0, 0.0});
	EXPECT(all->closeTo(hit, was.position + nose * 4.4, was.rotation, was.velocity - nose));
	EXPECT(!all->closeTo(hit, was.position + nose * 4.4, was.rotation, was.velocity + nose));
	EXPECT(!all->closeTo(hit, was.position - nose * 4.9, was.rotation, was.velocity));
	EXPECT(!all->closeTo(hit, was.position + was.rotation.rotate({0.0, 3.8, 0.0}), was.rotation, was.velocity));
	EXPECT(all->closeTo(hit, was.position + was.rotation.rotate({6.2, 0.0, 0.0}), was.rotation, was.velocity * -2.0));

	// Pushed half a metre aside and turned a little: it recovers.
	all->strike(hit);
	const Vec3 pushed = was.position + was.rotation.rotate({1.0, 0.5, 0.0});
	const Quat turned = Quat::fromAxisAngle({0, 0, 1}, 0.2) * was.rotation;
	int waited = 0;
	for (; waited < 600 && all->car(hit).loose; ++waited)
	{
		all->carry(hit, pushed, turned, {});
		all->update(player, 1.0 / 60.0);
	}
	SHOW("drives on after %.1f s", waited / 60.0);
	EXPECT(waited > 230 && waited < 250);
	EXPECT(all->car(hit).on && all->car(hit).placed == was.placed);
	EXPECT(length(all->car(hit).position - pushed) < 0.12);
	EXPECT(dot(all->car(hit).rotation.rotate({1, 0, 0}), turned.rotate({1, 0, 0})) > 0.995);

	// On its roof: the driver does not come back, and the others stop behind it.
	all->strike(hit);
	const Quat over = Quat::fromAxisAngle(was.rotation.rotate({1, 0, 0}), kPi) * was.rotation;
	for (int frame = 0; frame < 60 * 60; ++frame)
	{
		all->carry(hit, was.position, over, {});
		all->update(player, 1.0 / 60.0);
	}
	EXPECT(all->car(hit).on && all->car(hit).loose);
	EXPECT(tightest(*all, route) > 5.5);
	// The player drives away.
	for (int frame = 0; frame < 60 * 30; ++frame)
	{
		if (all->car(hit).loose) all->carry(hit, was.position, over, {});
		all->update(driver(route, 5000.0 + 15.0 * frame / 60.0, -1.7, 15.0), 1.0 / 60.0);
	}
	EXPECT(!all->car(hit).loose);
}

TEST("Traffic: nobody next to a player who has been put somewhere else, and as many as asked for")
{
	const Route& route = theRoad().route;
	const auto all = traffic();
	for (int frame = 0; frame < 300; ++frame) all->update(driver(route, 2000.0, -1.7, 0.0), 1.0 / 60.0);
	all->update(driver(route, 14000.0, -1.7, 0.0), 1.0 / 60.0);
	for (int i = 0; i < Traffic::kMost; ++i)
		if (all->car(i).on) EXPECT(std::abs(route.gap(all->car(i).distance, 14000.0)) > 44.0 && std::abs(route.gap(all->car(i).distance, 14000.0)) < 560.0);
	EXPECT(all->shown() >= 18);
	// Put back on the road where somebody drives: that one makes room, the others stay.
	int nearest = 0;
	for (int i = 0; i < Traffic::kMost; ++i)
		if (all->car(i).on && std::abs(route.gap(all->car(i).distance, 14000.0)) < std::abs(route.gap(all->car(nearest).distance, 14000.0))) nearest = i;
	Route::Projection there;
	there.distance = all->car(nearest).distance + 6.0;
	there.lateral = all->car(nearest).lateral;
	const int crowd = all->shown();
	all->clear(there);
	EXPECT(!all->car(nearest).on && all->shown() == crowd - 1);
	all->setCount(6);
	Real at = 14000.0;
	for (int frame = 0; frame < 60 * 60; ++frame) all->update(driver(route, at += 0.3, -1.7, 18.0), 1.0 / 60.0);
	EXPECT(all->shown() <= 6 && all->shown() >= 3);
	all->setCount(0);
	all->update(driver(route, at, -1.7, 18.0), 1.0 / 60.0);
	EXPECT(all->shown() == 0);
	EXPECT(all->ahead(at, -1.7, 1).gap > 9000.0);
}

TEST("Traffic: slower where street lamps stand, tunnels left out")
{
	const Route& route = theRoad().route;
	std::vector<StreetLamp> lamps;
	const auto light = [&](Real from, Real to, Real aside, bool always) {
		for (Real at = from; at < to; at += 28.0)
		{
			StreetLamp lamp;
			const RoutePoint road = route.at(at);
			lamp.place = road.position + road.left * aside + Vec3{0, 0, 8.0};
			lamp.always = always;
			lamp.real = true;
			lamps.push_back(lamp);
		}
	};
	light(3000.0, 4000.0, 5.0, false);
	light(8000.0, 9000.0, 4.0, true);
	const auto all = traffic();
	all->setTowns(lamps.data(), static_cast<int>(lamps.size()));
	SHOW("town %.2f, its edge %.2f, hills %.2f, tunnel %.2f", all->town(3500.0), all->town(2960.0), all->town(6000.0), all->town(8500.0));
	EXPECT(all->town(3500.0) > 0.99 && all->town(6000.0) == 0.0 && all->town(8500.0) == 0.0);
	// The same cars on the same kilometre, with and without its lamps.
	const auto open = traffic();
	Real inTown = 0.0, outside = 0.0;
	for (int frame = 0; frame < 60 * 60; ++frame)
	{
		for (Traffic* one : {all.get(), open.get()})
		{
			one->update(driver(route, 3500.0, 1.0e3, 0.0), 1.0 / 60.0);
			for (int i = 0; i < Traffic::kMost; ++i)
				if (one->car(i).on && std::abs(route.gap(3500.0, one->car(i).distance)) < 300.0) (one == all.get() ? inTown : outside) = std::max(one == all.get() ? inTown : outside, one->car(i).speed);
		}
	}
	SHOW("up to %.0f km/h in town, %.0f km/h on the same road without lamps", 3.6 * inTown, 3.6 * outside);
	EXPECT(inTown > 10.0 && inTown < 15.6);
	EXPECT(outside > inTown + 3.0);
}

TEST("Autopilot: stays behind a car that drives slowly, and stops when it stops")
{
	const RoadData& road = theRoad();
	const VehicleSpec spec = makeRS6();
	std::vector<LinePoint> line(road.points.size());
	const AutopilotStyle style;
	Autopilot::plan(road.route, style, line.data());
	Autopilot pilot;
	pilot.begin(road.route, line.data(), style);
	TestHost host(spec);
	const RoutePoint start = road.route.at(1000.0);
	host.body = host.car.place(start.position - start.left * 1.7, normalized(cross(start.tangent, start.left)), std::atan2(start.tangent.y, start.tangent.x), 12.0);
	int hint = -1;
	host.ground = [&](const Vec3& p) { return road.ground(p, hint, 0.0); };
	Real lead = 1040.0, least = 1.0e4;
	for (int i = 0; i < 120 * 60; ++i)
	{
		const Real pace = i < 120 * 40 ? 9.0 : 0.0;
		lead += pace * host.tick;
		const Real gap = road.route.gap(i > 0 ? pilot.where().distance : 1000.0, lead);
		pilot.limit(Traffic::following({gap, pace}, host.tele().speed));
		pilot.drive(spec, host.body, host.tele(), host.tick, host.controls);
		host.step();
		least = std::min(least, gap);
	}
	SHOW("never closer than %.1f m, %.2f m/s at the end", least, host.tele().speed);
	EXPECT(least > 6.0 && least < 14.0);
	EXPECT(std::abs(host.tele().speed) < 0.1);
}
