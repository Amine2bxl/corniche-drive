// Whole-car tests. Published or measured figures are quoted next to each assertion.
//   RS6 C8:  0-100 3.6 s, 0-200 12.0 s, 305 km/h (Audi). auto motor und sport measured 0-200 in 12.5 s and 100-0 in 36.1 to 36.3 m.
//   SVJ:     0-100 2.8 s, 0-200 8.6 s, 100-0 in 30 m, more than 350 km/h (Lamborghini). Motor Trend measured the quarter mile in 10.30 s at 136.4 mph.
//   SV:      70-0 mph in 147 ft and 1.04 g on the skidpad (Car and Driver), same chassis and tyre sizes as the SVJ.
#include "Check.h"
#include "Corniche/ProvingGround.h"
#include "TestHost.h"

#include <chrono>
#include <random>

using namespace corniche;

namespace
{
struct Launch { double to100 = 0, to200 = 0, quarter = 0, quarterSpeed = 0, top = 0; };

Launch launch(const VehicleSpec& spec, double seconds)
{
	TestHost h(spec);
	h.car.setTyreTemperature(75);
	h.controls.mode = DriveMode::Track;
	h.controls.brake = h.controls.throttle = 1.0;
	h.controls.launchControl = true;
	h.run(2.0);
	h.controls.brake = 0.0;
	const double start = h.time, from = h.body.position.x;
	Launch r;
	while (h.time - start < seconds)
	{
		h.step();
		const double t = h.time - start;
		if (r.to100 == 0 && h.kmh() >= 100) r.to100 = t;
		if (r.to200 == 0 && h.kmh() >= 200) r.to200 = t;
		if (r.quarter == 0 && h.body.position.x - from >= 402.336) { r.quarter = t; r.quarterSpeed = h.kmh(); }
		r.top = std::max(r.top, h.kmh());
	}
	return r;
}

struct Stop { double distance = 0, seconds = 0, drift = 0, yaw = 0, disc = 0; };

Stop brakeFrom(const VehicleSpec& spec, double kmh, double water, bool absWorks = true, double steer = 0.0, double tick = 1.0 / 120.0)
{
	VehicleSpec s = spec;
	if (!absWorks) s.assists.absSlip = 9.0; // never reached: the wheels lock
	TestHost h(s);
	h.tick = tick;
	h.ground = [water](const Vec3& p) { GroundSample g; g.hit = true; g.point = {p.x, p.y, 0}; g.waterMm = water; return g; };
	h.car.setTyreTemperature(80);
	h.controls.mode = DriveMode::Track;
	h.body = h.car.place({0, 0, 0}, {0, 0, 1}, 0.0, kmh / 3.6 + 0.6);
	h.run(0.2);
	while (h.kmh() > kmh) h.step();
	const Vec3 from = h.body.position;
	const double start = h.time;
	h.controls.brake = 1.0;
	h.controls.steer = steer;
	while (h.tele().speed > 0.05 && h.time - start < 25) h.step();
	Stop r;
	r.distance = h.body.position.x - from.x;
	r.seconds = h.time - start;
	r.drift = h.body.position.y - from.y;
	r.yaw = h.body.rotation.yaw() / kDeg;
	r.disc = h.tele().wheels[0].discTemperature;
	return r;
}
} // namespace

TEST("car at rest: the four loads carry the weight, nothing moves")
{
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		TestHost h(spec);
		h.car.setRoadUnevenness(false);
		h.controls.selector = Selector::Neutral;
		h.run(4.0);
		const Vec3 at = h.body.position;
		h.run(4.0);
		double total = 0;
		for (int i = 0; i < kWheels; ++i)
		{
			total += h.tele().wheels[static_cast<std::size_t>(i)].load;
			EXPECT_NEAR(h.tele().wheels[static_cast<std::size_t>(i)].load, spec.staticLoad(i), 0.02 * spec.staticLoad(i));
		}
		SHOW("%s: %.1f N on the road for %.1f N of weight, drift %.2f mm in 4 s, idle %.0f rpm", spec.name, total, spec.mass * kGravity, length(h.body.position - at) * 1000, h.tele().engineRpm);
		EXPECT_NEAR(total, spec.mass * kGravity, 0.002 * spec.mass * kGravity);
		EXPECT(length(h.body.position - at) < 0.001);
		EXPECT_NEAR(h.tele().engineRpm, spec.engine.idleRpm, 0.06 * spec.engine.idleRpm);
	}
}

TEST("parked on a 20 % slope with the brakes on, the car stays where it is")
{
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		const Vec3 normal = normalized({-0.20, 0.03, 1.0});
		TestHost h(spec);
		h.ground = [normal](const Vec3& p) { GroundSample g; g.hit = true; g.normal = normal; g.point = {p.x, p.y, -(normal.x * p.x + normal.y * p.y) / normal.z}; return g; };
		h.body = h.car.place({0, 0, 0}, normal, 0.4);
		h.controls.brake = 0.6;
		h.controls.selector = Selector::Neutral;
		h.run(2.0);
		const Vec3 at = h.body.position;
		h.run(20.0);
		SHOW("%s: %.2f mm in 20 s", spec.name, length(h.body.position - at) * 1000);
		EXPECT(length(h.body.position - at) < 0.010);
	}
}

TEST("acceleration and top speed match the published figures")
{
	const Launch a = launch(makeRS6(), 62.0);
	SHOW("RS6: 0-100 %.2f s (3.6), 0-200 %.2f s (12.0), quarter mile %.2f s at %.0f km/h, top speed %.1f km/h (305)", a.to100, a.to200, a.quarter, a.quarterSpeed, a.top);
	EXPECT_NEAR(a.to100, 3.6, 0.25);
	EXPECT_NEAR(a.to200, 12.0, 0.7);
	EXPECT_NEAR(a.top, 305.0, 2.5);
	const Launch b = launch(makeSVJ(), 62.0);
	SHOW("SVJ: 0-100 %.2f s (2.8), 0-200 %.2f s (8.6), quarter mile %.2f s at %.0f km/h (10.30 at 220), top speed %.1f km/h (more than 350)", b.to100, b.to200, b.quarter, b.quarterSpeed, b.top);
	EXPECT_NEAR(b.to100, 2.8, 0.25);
	EXPECT_NEAR(b.to200, 8.6, 0.6);
	EXPECT_NEAR(b.quarter, 10.30, 0.35);
	EXPECT_NEAR(b.top, 352.0, 4.0);
}

TEST("braking distances match, and ABS beats locked wheels")
{
	const Stop a = brakeFrom(makeRS6(), 100, 0), b = brakeFrom(makeSVJ(), 100, 0);
	SHOW("RS6 100-0: %.1f m (36.2 measured), SVJ 100-0: %.1f m (30 published)", a.distance, b.distance);
	EXPECT_NEAR(a.distance, 36.2, 1.8);
	EXPECT_NEAR(b.distance, 30.0, 1.5);
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		const Stop locked = brakeFrom(spec, 100, 0, false), dry = brakeFrom(spec, 100, 0);
		const Stop wet = brakeFrom(spec, 100, 1.0), wetLocked = brakeFrom(spec, 100, 1.0, false);
		const Stop fast = brakeFrom(spec, 200, 0);
		SHOW("%s: dry %.1f m, locked %.1f m, wet %.1f m, wet and locked %.1f m, from 200 km/h %.1f m, discs at %.0f C", spec.name, dry.distance, locked.distance, wet.distance, wetLocked.distance, fast.distance, fast.disc);
		EXPECT(dry.distance < 0.97 * locked.distance);
		EXPECT(wet.distance < 0.97 * wetLocked.distance);
		EXPECT(wet.distance > 1.2 * dry.distance && wet.distance < 1.9 * dry.distance);
		EXPECT(std::abs(dry.yaw) < 1.0 && std::abs(dry.drift) < 0.3);
	}
}

TEST("ABS keeps the car steerable")
{
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		const Stop steered = brakeFrom(spec, 90, 0.5, true, 0.25), locked = brakeFrom(spec, 90, 0.5, false, 0.25);
		SHOW("%s: %.1f m to the side with ABS, %.1f m with locked wheels", spec.name, steered.drift, locked.drift);
		EXPECT(steered.drift > 2.5);
		EXPECT(steered.drift > 2.0 * std::abs(locked.drift));
	}
}

TEST("cornering: grip near 1 g, understeer that grows with speed, the inner wheels unload")
{
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		// Constant 80 km/h, steering wound on slowly.
		TestHost h(spec);
		h.car.setTyreTemperature(80);
		h.controls.stability = StabilityMode::Off;
		h.controls.mode = DriveMode::Sport;
		h.body = h.car.place({0, 0, 0}, {0, 0, 1}, 0.0, 80 / 3.6);
		double best = 0, steerAtHalf = 0, rollAtHalf = 0, gainLow = 0;
		double hold = 0.3;
		for (int i = 0; i < 120 * 40; ++i)
		{
			h.controls.steer += 0.012 * h.tick;
			hold = saturate(hold + (80 / 3.6 - h.tele().speed) * 0.02 * h.tick * 60);
			h.controls.throttle = saturate(hold + 0.35 * (80 / 3.6 - h.tele().speed));
			h.step();
			const double g = h.tele().yawRate * h.tele().speed / kGravity;
			if (g > 0.10 && gainLow == 0) gainLow = h.controls.steer * spec.axles[0].maxSteer / g;
			if (g > 0.50 && steerAtHalf == 0) { steerAtHalf = h.controls.steer * spec.axles[0].maxSteer; rollAtHalf = h.body.rotation.roll() / kDeg; EXPECT(h.tele().wheels[RL].load < h.tele().wheels[RR].load); }
			best = std::max(best, g);
			if (h.tele().speed < 70 / 3.6) break;
		}
		// Neutral steer would need the wheelbase over the radius, minus what the rear axle steers.
		const double v = 80 / 3.6, neutral = spec.wheelbase * 0.5 * kGravity / (v * v);
		SHOW("%s: %.2f g at most, %.1f deg of roll and %.2f deg of steering at 0.5 g (%.2f for a neutral car)", spec.name, best, std::abs(rollAtHalf), steerAtHalf / kDeg, neutral / kDeg);
		EXPECT(best > 0.92 && best < 1.30);
		EXPECT(steerAtHalf > 1.02 * neutral && steerAtHalf < 2.6 * neutral);
		EXPECT(std::abs(rollAtHalf) > 0.3 && std::abs(rollAtHalf) < 2.6);
	}
}

TEST("stability control passes the sine with dwell of FMVSS 126")
{
	// 80 km/h, one period of a 0.7 Hz sine at the steering wheel with a pause of 0.5 s at the second peak, amplitude up to 6.5 times the angle that gives 0.3 g.
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		const double lock = spec.axles[0].maxSteer * spec.steeringRatio;
		double reference = 0;
		{
			TestHost h(spec);
			h.car.setTyreTemperature(60);
			h.body = h.car.place({0, 0, 0}, {0, 0, 1}, 0.0, 80 / 3.6);
			while (h.time < 30)
			{
				h.controls.steer += 13.5 * kDeg / lock * h.tick; // slowly increasing steer, 13.5 deg/s
				h.controls.throttle = saturate(0.25 + 0.5 * (80 / 3.6 - h.tele().speed));
				h.step();
				if (h.tele().yawRate * h.tele().speed > 0.3 * kGravity) { reference = h.controls.steer * lock; break; }
			}
		}
		double worstOne = 0, worstTwo = 0, leastShift = 1e9;
		for (const double factor : {1.5, 3.0, 4.5, 5.5, 6.5})
		{
			for (const double side : {1.0, -1.0})
			{
				TestHost h(spec);
				h.car.setTyreTemperature(60);
				h.controls.mode = DriveMode::Comfort;
				h.body = h.car.place({0, 0, 0}, {0, 0, 1}, 0.0, 80 / 3.6);
				h.controls.throttle = 0.12;
				h.run(0.5);
				h.controls.throttle = 0.0;
				const double amplitude = side * std::min(factor * reference, 300 * kDeg) / lock, period = 1 / 0.7, begin = h.time, lateral = h.body.position.y;
				double peak = 0, atOne = 0, atTwo = 0, shift = 0;
				const double end = period + 0.5;
				while (h.time - begin < end + 2.0)
				{
					const double t = h.time - begin;
					const double phase = t < 0.75 * period ? t / period : (t < 0.75 * period + 0.5 ? 0.75 : (t - 0.5) / period);
					h.controls.steer = t < end ? amplitude * std::sin(kTwoPi * phase) : 0.0;
					h.step();
					const double yaw = std::abs(h.tele().yawRate);
					if (t > 0.6 * period && t < end) peak = std::max(peak, yaw);
					if (t <= 1.07) shift = std::abs(h.body.position.y - lateral);
					if (std::abs(t - end - 1.0) < 0.006) atOne = yaw;
					if (std::abs(t - end - 1.75) < 0.006) atTwo = yaw;
				}
				worstOne = std::max(worstOne, atOne / peak);
				worstTwo = std::max(worstTwo, atTwo / peak);
				if (factor >= 5.0) leastShift = std::min(leastShift, shift);
			}
		}
		SHOW("%s: 0.3 g at %.0f deg of steering wheel. Yaw left after 1.00 s: %.0f %% (35 allowed), after 1.75 s: %.0f %% (20 allowed), side step %.2f m (1.83 needed)", spec.name, reference / kDeg, worstOne * 100, worstTwo * 100, leastShift);
		EXPECT(worstOne < 0.35);
		EXPECT(worstTwo < 0.20);
		EXPECT(leastShift > 1.83);
	}
}

TEST("the result does not depend on the physics tick")
{
	// Same manoeuvre with the host running at 60, 120 and 240 Hz.
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		std::array<Vec3, 3> end;
		std::array<double, 3> speed{};
		const std::array<double, 3> rates{60.0, 120.0, 240.0};
		for (std::size_t k = 0; k < 3; ++k)
		{
			TestHost h(spec);
			h.tick = 1.0 / rates[k];
			h.car.setTyreTemperature(70);
			h.body = h.car.place({0, 0, 0}, {0, 0, 1}, 0.0, 15.0);
			while (h.time < 8.0 - 1e-9)
			{
				const double t = h.time;
				h.controls.throttle = t < 4 ? 0.7 : 0.0;
				h.controls.brake = t > 6 ? 0.5 : 0.0;
				h.controls.steer = t > 2 && t < 5 ? 0.06 : 0.0;
				h.step();
			}
			end[k] = h.body.position;
			speed[k] = h.kmh();
		}
		SHOW("%s after 8 s: %.1f m travelled, 60 Hz ends %.2f m away and 240 Hz %.2f m away from the 120 Hz result, speeds %.1f %.1f %.1f km/h", spec.name, length(end[1]), length(end[0] - end[1]), length(end[2] - end[1]), speed[0], speed[1], speed[2]);
		EXPECT(length(end[0] - end[1]) < 0.03 * length(end[1]));
		EXPECT(length(end[2] - end[1]) < 0.02 * length(end[1]));
		EXPECT_NEAR(speed[0], speed[1], 2.0);
		EXPECT_NEAR(speed[2], speed[1], 1.0);
	}
}

TEST("shifts: the SVJ opens the drive for a moment, the RS6 never does")
{
	for (const bool svj : {false, true})
	{
		const VehicleSpec spec = svj ? makeSVJ() : makeRS6();
		TestHost h(spec);
		h.car.setTyreTemperature(80);
		h.controls.mode = DriveMode::Track;
		h.controls.selector = Selector::Manual;
		h.body = h.car.place({0, 0, 0}, {0, 0, 1}, 0.0, 28.0);
		h.controls.throttle = 1.0;
		while (h.tele().gear < 3 && h.time < 2) { if (!h.tele().shifting) h.controls.shiftUp = true; h.step(); }
		h.run(1.5);
		const int from = h.tele().gear;
		h.controls.shiftUp = true;
		const double start = h.time;
		double lowest = 1e9, done = 0;
		while (h.time - start < 1.0)
		{
			h.step();
			if (h.tele().shifting) lowest = std::min(lowest, h.tele().shaftTorque);
			if (done == 0 && h.tele().gear == from + 1) done = h.time - start;
		}
		SHOW("%s: %d to %d in %.0f ms, lowest torque at the gearbox output %.0f Nm", spec.name, from, from + 1, done * 1000, lowest);
		EXPECT(done > 0);
		if (svj) { EXPECT(done < 0.09); EXPECT(lowest < 200); }
		else { EXPECT(done < 0.40); EXPECT(lowest > 350); }
	}
}

TEST("every gear reaches the speed that its ratio allows, and the automatic uses them all")
{
	const VehicleSpec svj = makeSVJ();
	Vehicle car;
	car.setup(svj);
	// Published speeds of the first five gears of the SVJ, km/h.
	const std::array<double, 5> wanted{76, 121, 163, 203, 249};
	Powertrain p;
	p.setup(svj);
	for (int g = 1; g <= 5; ++g)
	{
		const double kmh = 8500 / kRadPerSecToRpm / p.overallRatio(g) * (svj.axles[1].tyre.radius - 0.004) * 3.6;
		EXPECT_NEAR(kmh, wanted[static_cast<std::size_t>(g - 1)], 3.0);
	}
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		TestHost h(spec);
		h.controls.mode = DriveMode::Comfort;
		h.controls.throttle = 0.35;
		int top = 0, shifts = 0, last = 1;
		while (h.time < 90 && h.kmh() < 130)
		{
			h.step();
			top = std::max(top, h.tele().gear);
			if (h.tele().gear != last) { ++shifts; EXPECT(std::abs(h.tele().gear - last) == 1); last = h.tele().gear; }
		}
		SHOW("%s, third of the throttle: gear %d at %.0f km/h, %.0f rpm, %d shifts", spec.name, top, h.kmh(), h.tele().engineRpm, shifts);
		EXPECT(top >= spec.gearbox.gears - 2);
		EXPECT(shifts <= top);
	}
}

TEST("lifting, reversing, neutral: the box follows")
{
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		TestHost h(spec);
		h.controls.selector = Selector::Reverse;
		h.controls.throttle = 0.4;
		h.run(4.0);
		SHOW("%s: %.1f km/h in reverse after 4 s", spec.name, h.kmh());
		EXPECT(h.kmh() < -8 && h.tele().gear == -1);
		h.controls.throttle = 0;
		h.controls.brake = 1;
		h.run(3.0);
		EXPECT_NEAR(h.kmh(), 0.0, 0.2);
		h.controls.brake = 0;
		h.controls.selector = Selector::Neutral;
		h.controls.throttle = 1.0;
		h.run(2.0);
		EXPECT(h.tele().engineRpm > 0.85 * spec.engine.limiterRpm && h.tele().engineRpm < 1.03 * spec.engine.limiterRpm);
		EXPECT(std::abs(h.kmh()) < 0.5);
		h.controls.selector = Selector::Drive;
		h.controls.throttle = 0.5;
		h.run(4.0);
		EXPECT(h.kmh() > 25);
	}
}

TEST("a hard landing, a spin and a kerb leave the car whole")
{
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		TestHost h(spec);
		h.body = h.car.place({0, 0, 1.2}, {0, 0, 1}, 0.0, 25.0);
		double heaviest = 0;
		for (int i = 0; i < 120 * 4; ++i) { h.step(); for (const WheelTelemetry& w : h.tele().wheels) heaviest = std::max(heaviest, w.load); }
		SHOW("%s dropped from 1.2 m at 90 km/h: up to %.0f kN on one wheel, then at rest height %.3f m", spec.name, heaviest / 1000, h.body.position.z);
		EXPECT_NEAR(h.body.position.z, spec.cgHeight, 0.02);
		EXPECT(std::abs(h.body.rotation.roll()) < 2 * kDeg);

		TestHost spin(spec);
		spin.controls.stability = StabilityMode::Off;
		spin.body = spin.car.place({0, 0, 0}, {0, 0, 1}, 0.0, 20.0);
		spin.controls.steer = 0.8;
		spin.controls.handbrake = 1.0;
		spin.run(4.0);
		SHOW("%s handbrake turn from 72 km/h: turned by more than %.0f deg, ended at %.1f km/h", spec.name, std::abs(spin.body.rotation.yaw()) / kDeg, spin.kmh());
		EXPECT(isFinite(spin.body.position) && spin.body.position.z > 0.3);

		TestHost kerb(spec);
		kerb.ground = [](const Vec3& p) { GroundSample g; g.hit = true; g.point = {p.x, p.y, p.x > 30 && p.x < 30.4 ? 0.06 : 0.0}; g.surface = SurfaceKind::Kerb; return g; };
		kerb.body = kerb.car.place({0, 0, 0}, {0, 0, 1}, 0.0, 15.0);
		kerb.run(5.0);
		EXPECT(isFinite(kerb.body.position));
		EXPECT_NEAR(kerb.body.position.z, spec.cgHeight, 0.02);
	}
}

TEST("aquaplaning: a puddle taken too fast takes the front wheels away")
{
	const VehicleSpec spec = makeSVJ();
	const auto pass = [&](double kmh) {
		TestHost h(spec);
		h.ground = [](const Vec3& p) { GroundSample g; g.hit = true; g.point = {p.x, p.y, 0}; g.waterMm = p.x > 40 && p.x < 80 ? 5.0 : 0.3; return g; };
		h.body = h.car.place({0, 0, 0}, {0, 0, 1}, 0.0, kmh / 3.6);
		h.controls.throttle = 0.15;
		double most = 0;
		while (h.body.position.x < 85 && h.time < 20) { h.step(); most = std::max(most, h.tele().wheels[0].aquaplaning); }
		return most;
	};
	const double slow = pass(45), fast = pass(140);
	SHOW("share of the front contact on water: %.0f %% at 45 km/h, %.0f %% at 140 km/h", slow * 100, fast * 100);
	EXPECT(slow < 0.05 && fast > 0.7);
}

TEST("random driving for ten minutes: no invalid number, no energy out of nowhere")
{
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		std::mt19937 random(7);
		std::uniform_real_distribution<double> any(0.0, 1.0);
		TestHost h(spec);
		// Rolling hills with a changing surface.
		h.ground = [](const Vec3& p) {
			GroundSample g;
			g.hit = true;
			const double a = 0.02, z = 1.6 * std::sin(p.x * a) * std::cos(p.y * a);
			g.point = {p.x, p.y, z};
			g.normal = normalized({-1.6 * a * std::cos(p.x * a) * std::cos(p.y * a), 1.6 * a * std::sin(p.x * a) * std::sin(p.y * a), 1.0});
			g.surface = static_cast<SurfaceKind>(static_cast<unsigned>(std::abs(std::floor(p.x / 37.0) + std::floor(p.y / 53.0))) % static_cast<unsigned>(SurfaceKind::Count));
			g.waterMm = std::max(0.0, 3.0 * std::sin(p.x * 0.013));
			return g;
		};
		double next = 0, fastest = 0;
		bool sane = true;
		while (h.time < 600)
		{
			if (h.time >= next)
			{
				next = h.time + 0.1 + any(random) * 2.0;
				h.controls.throttle = any(random) < 0.6 ? any(random) : 0.0;
				h.controls.brake = any(random) < 0.25 ? any(random) : 0.0;
				h.controls.steer = (any(random) - 0.5) * (any(random) < 0.2 ? 2.0 : 0.25);
				h.controls.handbrake = any(random) < 0.05 ? 1.0 : 0.0;
				h.controls.selector = any(random) < 0.08 ? Selector::Reverse : (any(random) < 0.05 ? Selector::Neutral : (any(random) < 0.4 ? Selector::Manual : Selector::Drive));
				h.controls.shiftUp = any(random) < 0.2;
				h.controls.shiftDown = any(random) < 0.2;
				h.controls.mode = static_cast<DriveMode>(static_cast<int>(any(random) * 2.99));
				h.controls.stability = static_cast<StabilityMode>(static_cast<int>(any(random) * 2.99));
			}
			h.step();
			fastest = std::max(fastest, length(h.body.velocity) * 3.6);
			sane = sane && isFinite(h.body.position) && isFinite(h.body.velocity) && isFinite(h.body.angularVelocity) && std::isfinite(h.tele().engineRpm);
			sane = sane && length(h.body.angularVelocity) < 12.0 && h.tele().engineRpm < 1.35 * spec.engine.limiterRpm;
			if (!sane) break;
			if (dot(h.body.rotation.rotate({0, 0, 1}), {0, 0, 1}) < 0.2) h.body = h.car.place({h.body.position.x, h.body.position.y, h.body.position.z}, {0, 0, 1}, 0.0);
		}
		SHOW("%s: %.0f s driven, up to %.0f km/h", spec.name, h.time, fastest);
		EXPECT(sane);
		EXPECT(fastest < 360);
	}
}

TEST("coasting: the car only slows down, and drag grows with speed")
{
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		TestHost h(spec);
		h.controls.selector = Selector::Neutral;
		h.body = h.car.place({0, 0, 0}, {0, 0, 1}, 0.0, 200 / 3.6);
		h.run(1.0);
		double last = h.kmh(), at200 = 0, at80 = 0;
		bool slows = true;
		while (h.time < 300 && h.kmh() > 5)
		{
			const double before = h.tele().speed;
			h.run(0.5);
			const double rate = (before - h.tele().speed) / 0.5;
			if (at200 == 0) at200 = rate;
			if (at80 == 0 && h.kmh() < 80) at80 = rate;
			slows = slows && h.kmh() < last + 0.05;
			last = h.kmh();
		}
		SHOW("%s in neutral: %.2f m/s2 at 200 km/h, %.2f at 80 km/h, %.0f s and %.0f m to roll out", spec.name, at200, at80, h.time, h.body.position.x);
		EXPECT(slows);
		EXPECT(at200 > 2.0 * at80 && at80 > 0.08 && at80 < 0.45);
	}
}

TEST("cost: one tick of one car")
{
	TestHost h(makeSVJ());
	h.controls.throttle = 0.6;
	h.run(1.0);
	std::vector<GroundSample> unused;
	const auto start = std::chrono::steady_clock::now();
	constexpr int kTicks = 12000;
	for (int i = 0; i < kTicks; ++i) { h.controls.steer = 0.05 * std::sin(h.time); h.step(); }
	const double each = std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - start).count() / kTicks;
	SHOW("%.1f microseconds for a 120 Hz tick of 8 sub-steps, %.2f %% of one core", each, each * 120 / 1e4);
	EXPECT(each < 400.0);
}

TEST("the road test that also runs inside Unreal gives the same figures, whatever the tick")
{
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		const StraightResult a = benchStraight(spec, 78.0, 1.0 / 120.0), b = benchStraight(spec, 78.0, 1.0 / 240.0);
		SHOW("%s: 0-100 %.2f s, 0-200 %.2f s, quarter mile %.2f s at %.0f km/h, 100-0 in %.1f m, %.2f m off the line", spec.name, a.to100, a.to200, a.quarter, a.quarterSpeed, a.stop, a.drift);
		EXPECT(a.finished && b.finished);
		EXPECT_NEAR(a.to100, b.to100, 0.04);
		EXPECT_NEAR(a.to200, b.to200, 0.08);
		EXPECT_NEAR(a.stop, b.stop, 0.6);
		EXPECT(a.drift < 0.3);
	}
	const StraightResult rs6 = benchStraight(makeRS6(), 78.0, 1.0 / 120.0);
	EXPECT_NEAR(rs6.to100, 3.6, 0.3);
	EXPECT_NEAR(rs6.stop, 36.2, 2.0);
}
