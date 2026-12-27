#include "Check.h"
#include "Corniche/Damage.h"
#include "Corniche/FrameStats.h"
#include "Corniche/PoseHistory.h"
#include "Corniche/QualityGovernor.h"
#include "TestHost.h"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <random>
#include <thread>
#include <vector>

using namespace corniche;

namespace
{
/** Drives the same controls with physics at a fixed 120 Hz under a renderer with its own frame times. */
struct Rendered { std::vector<double> times, x, spin; Vec3 end; };

Rendered renderAt(const std::vector<double>& frames)
{
	constexpr double kTick = 1.0 / 120.0;
	TestHost h(makeSVJ());
	h.car.setTyreTemperature(70);
	h.body = h.car.place({0, 0, 0}, {0, 0, 1}, 0.0, 20.0);
	PoseHistory history;
	history.push(PoseHistory::capture(0.0, h.body, h.tele(), h.car.specification()));
	double clock = 0.0;
	int ticks = 0;
	Rendered r;
	for (const double frame : frames)
	{
		clock += frame;
		while ((ticks + 1) * kTick <= clock + 1e-9 && ticks < 120 * 6)
		{
			const double t = ticks * kTick;
			h.controls.throttle = t < 3 ? 0.8 : 0.0;
			h.controls.steer = 0.03 * std::sin(t * 2.0);
			h.step();
			++ticks;
			history.push(PoseHistory::capture(ticks * kTick, h.body, h.tele(), h.car.specification()));
		}
		VisualState v;
		// Drawn one tick late, so that there is always a snapshot on both sides.
		if (clock - kTick > 0 && clock < 5.9 && history.sample(clock - kTick, v)) { r.times.push_back(clock - kTick); r.x.push_back(v.position.x); r.spin.push_back(v.wheels[0].spin); }
	}
	r.end = h.body.position;
	return r;
}

std::vector<double> steady(double fps, double seconds) { return std::vector<double>(static_cast<std::size_t>(fps * seconds), 1.0 / fps); }
} // namespace

TEST("the car goes to the same place whatever the frame rate, to the last bit")
{
	std::mt19937 random(3);
	std::uniform_real_distribution<double> any(0.004, 0.045);
	std::vector<double> uneven;
	for (double t = 0; t < 6.2; t += uneven.back()) uneven.push_back(any(random));
	const Rendered a = renderAt(steady(30, 6.2)), b = renderAt(steady(60, 6.2)), c = renderAt(steady(144, 6.2)), d = renderAt(uneven);
	SHOW("end of the run at 30, 60, 144 fps and at an uneven rate: x = %.9f %.9f %.9f %.9f m", a.end.x, b.end.x, c.end.x, d.end.x);
	EXPECT(a.end.x == b.end.x && b.end.x == c.end.x && c.end.x == d.end.x);
	EXPECT(a.end.y == b.end.y && b.end.y == c.end.y && c.end.y == d.end.y);
}

TEST("interpolated motion is smooth at 144 fps over 120 Hz physics")
{
	const Rendered r = renderAt(steady(144, 6.2));
	// Speed seen on screen, frame after frame: a repeated or skipped snapshot would show as 0 or as double.
	double worst = 0, raw = 0;
	for (std::size_t i = 2; i < r.x.size(); ++i)
	{
		const double v0 = (r.x[i - 1] - r.x[i - 2]) * 144, v1 = (r.x[i] - r.x[i - 1]) * 144;
		worst = std::max(worst, std::abs(v1 - v0));
		const double w0 = (r.spin[i - 1] - r.spin[i - 2]) * 144, w1 = (r.spin[i] - r.spin[i - 1]) * 144;
		raw = std::max(raw, std::abs(w1 - w0) / std::max(1.0, std::abs(w0)));
	}
	SHOW("%zu frames, largest change of the speed on screen %.3f m/s, of wheel speed %.1f %%", r.x.size(), worst, raw * 100);
	EXPECT(r.x.size() > 800);
	EXPECT(worst < 0.25);
	EXPECT(raw < 0.20);
}

TEST("snapshots cross from the physics thread to the game thread without a lock and without a tear")
{
	PoseHistory history;
	std::atomic<bool> done{false}, enough{false};
	std::atomic<int> writes{0};
	std::thread writer([&] {
		// On a busy machine the reader may not get a turn for a while: go on until it has seen enough.
		const auto limit = std::chrono::steady_clock::now() + std::chrono::seconds(20);
		for (int i = 1; i <= 200000 || (!enough && std::chrono::steady_clock::now() < limit); ++i)
		{
			writes = i;
			if (i % 4096 == 0) std::this_thread::yield();
			VisualState s;
			s.time = i * 0.001;
			// Every field carries the same number: a torn copy would mix two of them.
			s.position = {s.time, s.time, s.time};
			for (VisualWheel& w : s.wheels) w.spin = w.travel = w.load = s.time;
			s.engineRpm = s.speed = s.time;
			history.push(s);
		}
		done = true;
	});
	int samples = 0, torn = 0, backwards = 0;
	double last = -1;
	while (!done)
	{
		const double newest = history.newestTime();
		VisualState v;
		if (newest < 0 || !history.sample(newest - 0.0005, v)) continue;
		++samples;
		enough = samples > 1000;
		const auto same = [&](double x) { return std::abs(x - v.time) < 1e-9; };
		if (!same(v.position.x) || !same(v.position.z) || !same(v.wheels[3].spin) || !same(v.wheels[0].load) || !same(v.speed)) ++torn;
		if (v.time < last - 1e-9) ++backwards;
		last = v.time;
	}
	writer.join();
	SHOW("%d reads during %d writes, %d torn, %d going back in time, %u dropped because the reader was busy", samples, writes.load(), torn, backwards, history.dropped());
	EXPECT(samples > 100 && torn == 0 && backwards == 0);
}

TEST("frame statistics agree with a slow, obvious calculation")
{
	std::mt19937 random(11);
	std::lognormal_distribution<double> body(std::log(12.0), 0.08);
	constexpr int n = 9000;
	std::vector<FrameSample> memory(n);
	std::vector<float> scratch(n);
	FrameStats stats;
	stats.attach(memory.data(), scratch.data(), n);
	std::vector<double> all;
	double clock = 0;
	for (int i = 0; i < n; ++i)
	{
		FrameSample s;
		s.frameMs = static_cast<float>(body(random));
		s.gameMs = 5.0f;
		s.renderMs = 6.0f;
		s.gpuMs = s.frameMs * 0.95f;
		// Five planted hitches, each with a known culprit.
		if (i == 1000 || i == 4000) { s.frameMs = 60.0f; s.gameMs = 55.0f; s.gpuMs = 12.0f; }
		if (i == 2000) { s.frameMs = 45.0f; s.gpuMs = 44.0f; }
		if (i == 3000) { s.frameMs = 38.0f; s.renderMs = 34.0f; s.gpuMs = 12.0f; }
		if (i == 5000) { s.frameMs = 90.0f; s.gpuMs = 12.0f; }
		clock += static_cast<double>(s.frameMs) / 1000;
		s.time = static_cast<float>(clock);
		s.distance = static_cast<float>(i) * 0.3f;
		all.push_back(static_cast<double>(s.frameMs));
		EXPECT(stats.add(s));
	}
	EXPECT(!stats.add({}));
	const FrameSummary r = stats.summary();
	std::vector<double> sorted = all;
	std::sort(sorted.begin(), sorted.end());
	double sum = 0, worst90 = 0, worst9 = 0;
	for (double v : all) sum += v;
	for (int i = 0; i < 90; ++i) worst90 += sorted[static_cast<std::size_t>(n - 1 - i)];
	for (int i = 0; i < 9; ++i) worst9 += sorted[static_cast<std::size_t>(n - 1 - i)];
	EXPECT_NEAR(r.averageFps, 1000.0 * n / sum, 1e-6);
	EXPECT_NEAR(r.lowOnePercentFps, 1000.0 * 90 / worst90, 1e-6);
	EXPECT_NEAR(r.lowPointOneFps, 1000.0 * 9 / worst9, 1e-6);
	EXPECT_NEAR(r.medianMs, sorted[n / 2 - 1], 1e-5);
	EXPECT_NEAR(r.p95Ms, sorted[static_cast<std::size_t>(0.95 * n) - 1], 1e-5);
	EXPECT_NEAR(r.p99Ms, sorted[static_cast<std::size_t>(0.99 * n) - 1], 1e-5);
	EXPECT(r.hitches == 5 && stats.hitchCount() == 5);
	SHOW("average %.1f fps, 1 %% low %.1f, 0.1 %% low %.1f, p99 %.1f ms, %d hitches blamed on %c %c %c %c %c", r.averageFps, r.lowOnePercentFps, r.lowPointOneFps, r.p99Ms, r.hitches,
	     stats.hitch(0).cause, stats.hitch(1).cause, stats.hitch(2).cause, stats.hitch(3).cause, stats.hitch(4).cause);
	EXPECT(stats.hitch(0).cause == 'G' && stats.hitch(1).cause == 'P' && stats.hitch(2).cause == 'R' && stats.hitch(3).cause == 'G' && stats.hitch(4).cause == '?');
	EXPECT_NEAR(static_cast<double>(stats.hitch(1).distance), 600.0, 0.01);
}

TEST("a scene that slowly gets heavier is not a hitch")
{
	std::vector<FrameSample> memory(4000);
	std::vector<float> scratch(4000);
	FrameStats stats;
	stats.attach(memory.data(), scratch.data(), 4000);
	for (int i = 0; i < 4000; ++i) stats.add({static_cast<float>(9.0 + 0.004 * i), 4, 4, 8, 0, 0});
	EXPECT(stats.summary().hitches == 0);
}

namespace
{
struct Drive { double overBudget = 0, average = 0, worstRun = 0; int levelChanges = 0, reversals = 0; double lowestScale = 1, endLevel = 0, endScale = 0; };

/** A pretend graphics card: time = fixed part + pixels, times the weight of the scene, times the cost of the quality level. */
/** `engineScale`: the resolution is moved by the engine, as Unreal does, and the governor only watches it and chooses the level. */
Drive simulateCard(double cardSpeed, double targetMs, double seconds, double memoryAtTop, bool noisy, bool engineScale = false)
{
	std::mt19937 random(5);
	std::normal_distribution<double> noise(0.0, 0.035);
	GovernorSettings s;
	s.targetMs = targetMs;
	QualityGovernor g;
	g.setup(s, 4);
	const std::array<double, 5> cost{0.52, 0.64, 0.77, 0.90, 1.0};
	Drive r;
	double clock = 0, run = 0, host = s.maxScale, seen = 0;
	int frames = 0, direction = 0;
	while (clock < seconds)
	{
		const double scene = 1.0 + 0.22 * std::sin(clock * 0.21) + 0.10 * std::sin(clock * 0.9) + (std::fmod(clock, 60.0) > 45.0 ? 0.15 : 0.0);
		const double scale = engineScale ? host : g.scale(), pixels = square(scale / 0.67);
		double gpu = (3.2 + 9.0 * pixels) * scene * cost[static_cast<std::size_t>(g.level())] / cardSpeed;
		if (noisy) gpu *= std::max(0.7, 1.0 + noise(random));
		if (noisy && frames % 700 == 699) gpu *= 3.0; // a lone hitch
		const double frame = std::max(gpu, 6.0) / 1000;
		const int before = g.level();
		seen += (gpu - seen) * 0.12;
		if (engineScale && frames % 8 == 7) host = clampReal(host * std::pow(0.9 * targetMs / seen, 0.45), s.minScale, s.maxScale);
		if (g.update({gpu, 6.0, memoryAtTop - 0.05 * (4 - g.level()), true, engineScale ? host : 0.0}, frame))
		{
			++r.levelChanges;
			const int step = g.level() > before ? 1 : -1;
			if (direction != 0 && step != direction) ++r.reversals;
			direction = step;
		}
		if (clock > 8)
		{
			if (gpu > targetMs) { r.overBudget += frame; run += frame; r.worstRun = std::max(r.worstRun, run); }
			else run = 0;
		}
		r.average += gpu;
		r.lowestScale = std::min(r.lowestScale, scale);
		clock += frame;
		++frames;
	}
	r.average /= frames;
	r.overBudget /= seconds - 8;
	r.endLevel = g.level();
	r.endScale = g.scale();
	return r;
}
} // namespace

TEST("quality governor: holds the target on a slow, a fair and a fast card, without see-sawing")
{
	for (const double speed : {0.62, 1.0, 1.7})
	{
		const Drive d = simulateCard(speed, 1000.0 / 60, 600, 0.80, true);
		SHOW("card x%.2f: %.1f ms on average for 16.7, over budget %.1f %% of the time, %.2f s in a row at most, %d level changes (%d reversals), scale down to %.2f, ends at level %.0f", speed, d.average, d.overBudget * 100, d.worstRun, d.levelChanges, d.reversals, d.lowestScale, d.endLevel);
		EXPECT(d.overBudget < 0.04);
		EXPECT(d.worstRun < 1.5);
		EXPECT(d.reversals <= 6);
	}
	// The same three cards when the engine moves the resolution by itself.
	for (const double speed : {0.62, 1.0, 1.7})
	{
		const Drive d = simulateCard(speed, 1000.0 / 60, 600, 0.80, true, true);
		SHOW("card x%.2f, scale moved by the engine: %.1f ms on average, over budget %.1f %% of the time, %.2f s in a row at most, %d level changes (%d reversals), ends at level %.0f", speed, d.average, d.overBudget * 100, d.worstRun, d.levelChanges, d.reversals, d.endLevel);
		EXPECT(d.overBudget < 0.06);
		EXPECT(d.worstRun < 1.6);
		EXPECT(d.reversals <= 6);
	}
	// A card with power to spare stays at the top.
	const Drive strong = simulateCard(2.2, 1000.0 / 60, 300, 0.80, true);
	EXPECT(strong.levelChanges == 0 && strong.lowestScale > 0.66);
}

TEST("pace: every picture stays the same number of refreshes on the screen")
{
	const auto is = [](Real hertz, Real wanted, int refreshes, Real fps) { const Pacing p = paceFor(hertz, wanted); return p.refreshes == refreshes && std::abs(p.fps - fps) < 1e-6; };
	EXPECT(is(144.0, 60.0, 2, 72.0));
	EXPECT(is(60.0, 60.0, 1, 60.0));
	EXPECT(is(59.94, 60.0, 1, 59.94));
	EXPECT(is(120.0, 60.0, 2, 60.0));
	EXPECT(is(165.0, 60.0, 2, 82.5));
	EXPECT(is(240.0, 60.0, 4, 60.0));
	EXPECT(is(50.0, 60.0, 1, 50.0));
	EXPECT(is(144.0, 30.0, 4, 36.0));
}

TEST("quality governor: gives up detail before the video memory runs out")
{
	const Drive d = simulateCard(1.6, 1000.0 / 60, 120, 0.99, true);
	SHOW("99 %% of the memory at the top level: ends at level %.0f after %d changes", d.endLevel, d.levelChanges);
	EXPECT(d.endLevel <= 3 && d.levelChanges <= 3);
}

TEST("damage: depth follows the speed of the impact, dents stay where they were made")
{
	DamageModel m;
	EXPECT(!m.impact({2, 0, 0}, {-1, 0, 0}, 1700 * 0.8, 1700)); // walking pace
	EXPECT(m.size() == 0);
	EXPECT(m.impact({2.2, 0.4, 0.1}, {-1, 0, 0}, 1700 * 30 / 3.6, 1700));
	const Vec3 at = m.displacement({2.2, 0.4, 0.1}), far = m.displacement({-2.0, 0.0, 0.0});
	SHOW("30 km/h into a wall: %.0f cm deep, severity %.2f", -at.x * 100, m.severity());
	EXPECT(at.x < -0.18 && at.x > -0.34);
	EXPECT_NEAR(length(far), 0.0, 0.0);
	for (int i = 0; i < 200; ++i) m.impact({2.0 * std::sin(i * 1.0), 0.9 * std::cos(i * 1.7), 0}, {0, 1, 0}, 1700 * 9, 1700);
	EXPECT(m.size() <= DamageModel::kDents);
	EXPECT(length(m.displacement({2.0, 0, 0})) <= 0.4001);
	EXPECT_NEAR(m.severity(), 1.0, 0.0);
}

TEST("wheels as they are drawn: they roll forward, steer to the left, lean, and stand on the road")
{
	for (const VehicleSpec& spec : {makeRS6(), makeSVJ()})
	{
		VisualWheel still;
		Real x = 0.0;
		for (int i = 0; i < kWheels; ++i)
		{
			const WheelPose p = wheelPose(spec, i, still);
			x += 0.25 * p.position.x;
			EXPECT((p.position.y > 0.0) == (sideOf(i) > 0.0));
			EXPECT(p.position.z > 0.9 * spec.axleOf(i).tyre.radius && p.position.z < spec.axleOf(i).tyre.radius);
		}
		EXPECT_NEAR(x, 0.0, 1e-9); // the reference point is half way between the axles
		EXPECT_NEAR(wheelPose(spec, 0, still).position.x - wheelPose(spec, 2, still).position.x, spec.wheelbase, 1e-9);

		VisualWheel w;
		w.spin = 0.3;
		EXPECT(wheelPose(spec, 0, w).rotation.rotate({0, 0, 1}).x > 0.2); // the top goes forward
		w = {};
		w.steer = 0.3;
		EXPECT(wheelPose(spec, 0, w).rotation.rotate({1, 0, 0}).y > 0.2); // positive steers to the left
		w = {};
		w.camber = 0.05;
		EXPECT(wheelPose(spec, 0, w).upright.rotate({0, 0, 1}).y > 0.04); // positive leans to the left
		w = {};
		w.travel = 0.05;
		EXPECT_NEAR(wheelPose(spec, 0, w).position.z - wheelPose(spec, 0, still).position.z, 0.05, 1e-12);
	}
	// The wheels of a car at rest are where the physics puts them.
	Vehicle car;
	car.setup(makeSVJ());
	const Vec3 hub = car.hubPosition(1) + centreOfMass(car.specification()), drawn = wheelPose(car.specification(), 1, VisualWheel{}).position;
	EXPECT(length(hub - drawn) < 1e-9);
}
