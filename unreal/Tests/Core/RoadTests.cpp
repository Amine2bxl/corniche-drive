#include "Check.h"
#include "RoadHost.h"

using namespace corniche;

namespace
{
struct Lap { double seconds = 0, worstOffLine = 0, average = 0, top = 0, slowest = 1e9, distance = 0, offRoad = 0, worstLateral = 0; int gearChanges = 0; bool finished = false; };

Lap driveLap(const RoadData& road, const VehicleSpec& spec, const AutopilotStyle& style, double water, double from = 0.0, double metres = 0.0)
{
	std::vector<LinePoint> line(road.points.size());
	Autopilot::plan(road.route, style, line.data());
	TestHost h(spec);
	h.car.setTyreTemperature(65);
	h.controls.mode = DriveMode::Sport;
	const RoutePoint start = road.route.at(from);
	std::array<int, 4> hints{-1, -1, -1, -1};
	int turn = 0;
	h.ground = [&](const Vec3& p) { const auto w = static_cast<std::size_t>(turn++ % 4); return road.ground(p, hints[w], water); };
	h.body = h.car.place(start.position + start.left * (style.lane * 0.5 * start.width), cross(start.tangent, start.left), std::atan2(start.tangent.y, start.tangent.x));
	Autopilot pilot;
	pilot.begin(road.route, line.data(), style);
	const double wanted = metres > 0.0 ? metres : road.route.length();
	Lap r;
	int gear = 1;
	while (pilot.travelled() < wanted && h.time < 4000)
	{
		pilot.drive(spec, h.body, h.tele(), h.tick, h.controls);
		h.step();
		r.top = std::max(r.top, h.kmh());
		if (h.time > 6)
		{
			r.slowest = std::min(r.slowest, h.kmh());
			r.worstOffLine = std::max(r.worstOffLine, std::abs(pilot.laneError()));
			r.worstLateral = std::max(r.worstLateral, std::abs(h.tele().acceleration.y));
		}
		if (h.tele().wheels[0].surface == SurfaceKind::Gravel || h.tele().wheels[3].surface == SurfaceKind::Gravel) r.offRoad += h.tick;
		if (h.tele().gear != gear) { ++r.gearChanges; gear = h.tele().gear; }
		if (!isFinite(h.body.position) || std::abs(pilot.laneError()) > 12.0) break;
	}
	r.finished = pilot.travelled() >= wanted;
	r.seconds = h.time;
	r.distance = pilot.travelled();
	r.average = r.distance / r.seconds * 3.6;
	return r;
}
} // namespace

TEST("road: 23.5 km of survey turn into a clean closed line")
{
	RoadData road;
	EXPECT(road.load());
	SHOW("%d points, %.2f km", road.route.size(), road.route.length() / 1000);
	EXPECT_NEAR(road.route.length(), 23580, 40);
	double worst = 0, steepest = 0;
	for (int i = 0; i < road.route.size(); ++i)
	{
		const RoutePoint& p = road.route.sample(i);
		EXPECT_NEAR(length(p.tangent), 1.0, 1e-9);
		EXPECT_NEAR(dot(p.tangent, p.left), 0.0, 0.02);
		steepest = std::max(steepest, std::abs(p.tangent.z));
		// Projecting a point placed beside the road gives back where it was put.
		if (i % 97 == 0)
		{
			const Route::Projection q = road.route.project(p.position + p.left * 1.5, i);
			worst = std::max(worst, std::abs(q.lateral - 1.5));
			EXPECT(std::abs(road.route.gap(q.distance, p.distance)) < 0.7);
		}
	}
	SHOW("steepest slope %.1f %%, lateral projection good to %.0f mm", steepest * 100, worst * 1000);
	EXPECT(worst < 0.06);
	EXPECT_NEAR(road.route.gap(road.route.length() - 5, 5), 10.0, 1e-6);
}

namespace
{
void fullLap(const VehicleSpec& spec)
{
	RoadData road;
	EXPECT(road.load());
	const Lap lap = driveLap(road, spec, {}, 0.0);
	SHOW("%s: %.2f km in %.0f s, %.0f km/h on average, %.0f at most, %.0f at least, %.2f m off the line at worst, %.1f m/s2 sideways, %d gear changes, %.1f s off the asphalt",
	     spec.name, lap.distance / 1000, lap.seconds, lap.average, lap.top, lap.slowest, lap.worstOffLine, lap.worstLateral, lap.gearChanges, lap.offRoad);
	EXPECT(lap.finished);
	EXPECT(lap.worstOffLine < 1.0);
	EXPECT(lap.offRoad < 0.5);
	EXPECT(lap.worstLateral < 9.0);
}
} // namespace

TEST("road: rain stops where a tunnel begins, on both sides of the mouth")
{
	RoadData road;
	EXPECT(road.load());
	int mouths = 0, hint = -1;
	for (Real distance = 0.0; distance < road.route.length(); distance += 1.0)
	{
		const RoutePoint here = road.route.at(distance);
		const Vec3 eye = here.position + here.left * 1.5 + Vec3{0.0, 0.0, 1.4};
		const Route::Projection nearest = road.route.project(eye, hint);
		hint = nearest.index;
		const Route::Shelter shelter = road.route.shelter(eye, nearest, 12.0);
		EXPECT(shelter.covered == road.route.sample(nearest.index).tunnel || (shelter.mouth && std::abs(dot(eye - shelter.point, shelter.outwards)) < 2.5));
		if (!shelter.mouth) continue;
		EXPECT(shelter.covered == (dot(eye - shelter.point, shelter.outwards) < 0.0));
		// The way out leads into the open, the way in under the vault.
		EXPECT(!road.route.sample(road.route.project(shelter.point + shelter.outwards * 3.0, hint).index).tunnel && road.route.sample(road.route.project(shelter.point - shelter.outwards * 3.0, hint).index).tunnel);
		if (std::abs(dot(eye - shelter.point, shelter.outwards)) <= 0.5) ++mouths;
		// Over the hill it rains.
		EXPECT(!road.route.shelter(eye + Vec3{0.0, 0.0, 30.0}, road.route.project(eye + Vec3{0.0, 0.0, 30.0}, hint), 12.0).covered);
	}
	int ends = 0;
	for (int i = 0; i < road.route.size(); ++i) ends += road.route.sample(i).tunnel != road.route.sample(i + 1).tunnel;
	SHOW("%d mouths passed, %d in the survey", mouths, ends);
	EXPECT(mouths == ends && ends >= 10);
}

TEST("autopilot: a full lap of the real road with the RS6, on its side, without leaving the asphalt") { fullLap(makeRS6()); }
TEST("autopilot: a full lap of the real road with the SVJ, on its side, without leaving the asphalt") { fullLap(makeSVJ()); }

TEST("autopilot: the same road in the rain, and a fast run")
{
	RoadData road;
	EXPECT(road.load());
	AutopilotStyle careful;
	careful.lateral = 3.6;
	careful.braking = 3.6;
	careful.topSpeed = 27.0;
	const Lap rain = driveLap(road, makeRS6(), careful, 0.8, 2000.0, 6000.0);
	SHOW("RS6 in the rain: 6 km at %.0f km/h, %.2f m off the line at worst", rain.average, rain.worstOffLine);
	EXPECT(rain.finished && rain.worstOffLine < 1.0);
	AutopilotStyle fast;
	fast.lateral = 7.8;
	fast.braking = 7.5;
	fast.accelerating = 7.0;
	fast.topSpeed = 58.0;
	fast.lane = -0.25;
	fast.freedom = 1.6;
	const Lap attack = driveLap(road, makeSVJ(), fast, 0.0, 4000.0, 8000.0);
	SHOW("SVJ flat out: 8 km at %.0f km/h, %.0f at most, %.2f m off the line at worst, %.1f m/s2 sideways", attack.average, attack.top, attack.worstOffLine, attack.worstLateral);
	EXPECT(attack.finished && attack.worstOffLine < 1.6);
	EXPECT(attack.average > 1.15 * rain.average);
}

TEST("input: a thumb cannot overload the front tyres at speed, and lets go smoothly")
{
	const VehicleSpec spec = makeSVJ();
	Telemetry car;
	DriverInput input;
	Controls c;
	RawInput raw;
	raw.steer = 1.0;
	raw.steeringHelp = 0.0;
	const auto settle = [&](double speed) { car.speed = speed; for (int i = 0; i < 240; ++i) input.apply(raw, spec, car, 1.0 / 120, c); return c.steer * spec.axles[0].maxSteer / kDeg; };
	const double slow = settle(3), town = settle(14), motorway = settle(55);
	SHOW("full thumb: %.1f deg at 11 km/h, %.1f at 50, %.1f at 198", slow, town, motorway);
	EXPECT(slow > 0.95 * spec.axles[0].maxSteer / kDeg);
	EXPECT(motorway > 7.0 && motorway < 12.0 && town > motorway && town < slow);
	// Keyboard: no step bigger than the hands could make.
	raw.device = InputDevice::Keyboard;
	double last = 0, biggest = 0;
	input.reset();
	car.speed = 25;
	for (int i = 0; i < 480; ++i)
	{
		raw.steer = (i / 60) % 2 ? 1.0 : -1.0;
		input.apply(raw, spec, car, 1.0 / 120, c);
		biggest = std::max(biggest, std::abs(c.steer - last));
		last = c.steer;
	}
	EXPECT(biggest < 0.03);
	// Counter-steer help points the wheels where the car is going.
	raw.steer = 0.0;
	raw.device = InputDevice::Pad;
	raw.steeringHelp = 1.0;
	car.lateralSpeed = 8.0;
	input.reset();
	for (int i = 0; i < 240; ++i) input.apply(raw, spec, car, 1.0 / 120, c);
	EXPECT(c.steer > 0.1);
}
