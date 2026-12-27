// The cameras must not add a tremor of their own: same view whatever the frame rate, steady when pictures come at an uneven pace, never behind a wall.
#include "Check.h"
#include "Corniche/Camera.h"
#include "Corniche/Driver.h"
#include "TestHost.h"

#include <algorithm>
#include <random>
#include <vector>

using namespace corniche;

namespace
{
/** A drive given by formulas, so that every frame rate sees the same car. */
CameraInput slalom(double t)
{
	CameraInput in;
	const double speed = 12.0 + 6.0 * t, x = 12.0 * t + 3.0 * t * t, bend = 0.05 * std::sin(1.3 * t);
	in.position = {x, 4.0 * std::sin(0.02 * x), 0.03 * x};
	const double slide = 4.0 * 0.02 * std::cos(0.02 * x);
	in.rotation = Quat::fromYawPitchRoll(std::atan(slide) + bend, -0.03, 0.01 * std::sin(2.0 * t));
	in.velocity = {speed, speed * slide, 0.03 * speed};
	in.acceleration = {6.0, 3.0 * std::sin(1.3 * t), 0.0};
	in.yawRate = 0.065 * std::cos(1.3 * t);
	return in;
}

std::vector<double> frames(double seconds, double fps) { return std::vector<double>(static_cast<std::size_t>(seconds * fps + 0.5), 1.0 / fps); }

std::vector<double> unevenFrames(double seconds)
{
	std::mt19937 random(11);
	std::uniform_real_distribution<double> any(0.004, 0.045);
	std::vector<double> f;
	for (double t = 0; t < seconds; t += f.back()) f.push_back(any(random));
	return f;
}

double turnBetween(const Quat& a, const Quat& b)
{
	const Quat d = a.conjugate() * b;
	return 2.0 * std::atan2(std::sqrt(d.x * d.x + d.y * d.y + d.z * d.z), std::abs(d.w)) / kDeg;
}
} // namespace

TEST("cameras: at a steady speed the view does not tremble when pictures come at an uneven pace")
{
	for (const CameraView view : {CameraView::Chase, CameraView::Cockpit, CameraView::Hood})
	{
		CameraRig rig;
		rig.setup(makeSVJCameras());
		rig.use(view);
		double t = 0.0, lowest = 1e9, highest = -1e9, turned = 0.0;
		Quat first;
		bool started = false;
		for (const double dt : unevenFrames(9.0))
		{
			t += dt;
			// A bend of 60 m at 25 m/s, on a slope.
			CameraInput in;
			const double angle = 25.0 / 60.0 * t;
			in.position = {60.0 * std::sin(angle), 60.0 * (1.0 - std::cos(angle)), 0.05 * 25.0 * t};
			in.rotation = Quat::fromYawPitchRoll(angle, -std::atan(0.05), 0.02);
			in.velocity = {25.0 * std::cos(angle), 25.0 * std::sin(angle), 1.25};
			in.acceleration = {0.0, 25.0 * 25.0 / 60.0, 0.0};
			in.yawRate = 25.0 / 60.0;
			const CameraPose& p = rig.update(in, dt);
			if (t < 4.0) continue;
			const double away = length(in.rotation.unrotate(p.position - in.position));
			lowest = std::min(lowest, away);
			highest = std::max(highest, away);
			const Quat seen = in.rotation.conjugate() * p.rotation;
			if (!started) { first = seen; started = true; }
			turned = std::max(turned, turnBetween(first, seen));
		}
		SHOW("view %d: distance to the car steady within %.4f mm, direction within %.5f deg", static_cast<int>(view), 1000.0 * (highest - lowest), turned);
		EXPECT(highest - lowest < 0.0005);
		EXPECT(turned < 0.01);
	}
}

TEST("cameras: the same drive gives the same view at 30, 60, 144 pictures per second and at an uneven pace")
{
	for (const CameraView view : {CameraView::Chase, CameraView::Cockpit})
	{
		const auto film = [&](const std::vector<double>& pace) {
			CameraRig rig;
			rig.setup(makeRS6Cameras());
			rig.use(view);
			std::vector<CameraPose> seen;
			double t = 0.0, next = 1.0;
			for (double dt : pace)
			{
				// Each run stops on the same instants.
				if (t + dt >= next - 1e-9)
				{
					const double left = t + dt - next;
					t = next;
					seen.push_back(rig.update(slalom(t), dt - left));
					next += 0.5;
					dt = left;
					if (dt < 1e-6) continue;
				}
				t += dt;
				rig.update(slalom(t), dt);
			}
			return seen;
		};
		const auto fine = film(frames(9.0, 960.0));
		for (const auto& pace : {frames(9.0, 30.0), frames(9.0, 60.0), frames(9.0, 144.0), unevenFrames(9.0)})
		{
			const auto seen = film(pace);
			double gap = 0.0, turned = 0.0, lens = 0.0;
			for (std::size_t i = 0; i < std::min(fine.size(), seen.size()); ++i)
			{
				gap = std::max(gap, length(fine[i].position - seen[i].position));
				turned = std::max(turned, turnBetween(fine[i].rotation, seen[i].rotation));
				lens = std::max(lens, std::abs(fine[i].verticalFov - seen[i].verticalFov));
			}
			SHOW("view %d, %5.1f pictures per second: camera within %.1f mm, %.3f deg, lens within %.3f deg", static_cast<int>(view), static_cast<double>(pace.size()) / 9.0, 1000.0 * gap, turned, lens);
			EXPECT(gap < 0.03);
			EXPECT(turned < 0.25);
			EXPECT(lens < 0.05);
		}
	}
}

TEST("cameras: brakes, throttle and looking around move the view the right way")
{
	CameraRig rig;
	rig.setup(makeSVJCameras());
	const auto settle = [&rig](CameraInput in, double seconds) { CameraPose p; for (double t = 0; t < seconds; t += 1.0 / 60.0) p = rig.update(in, 1.0 / 60.0); return p; };
	CameraInput in;
	in.velocity = {30.0, 0.0, 0.0};
	const CameraPose cruise = settle(in, 2.0);
	EXPECT(cruise.position.x < -4.0 && cruise.position.z > 1.0 && std::abs(cruise.position.y) < 0.02);
	EXPECT(cruise.rotation.rotate({1, 0, 0}).x > 0.9);
	in.acceleration = {-10.0, 0.0, 0.0};
	const CameraPose braking = settle(in, 2.0);
	in.acceleration = {8.0, 0.0, 0.0};
	const CameraPose pushing = settle(in, 2.0);
	SHOW("chase camera %.2f m behind at a steady speed, %.2f m under braking, %.2f m under full throttle", -cruise.position.x, -braking.position.x, -pushing.position.x);
	EXPECT(braking.position.x > cruise.position.x + 0.2);
	EXPECT(pushing.position.x < cruise.position.x - 0.2);
	in.acceleration = {};
	in.stickX = 0.6;
	const CameraPose right = settle(in, 1.0);
	EXPECT(right.rotation.rotate({1, 0, 0}).y < -0.5); // to the right, so the camera stands on the left
	EXPECT(right.position.y > 1.0);
	in.stickX = 0.0;
	in.lookBack = true;
	EXPECT(settle(in, 1.0).rotation.rotate({1, 0, 0}).x < -0.9);
	in.lookBack = false;

	// The mouse adds up, then the view comes back on its own.
	in.dragX = 0.5;
	rig.update(in, 1.0 / 60.0);
	in.dragX = 0.0;
	EXPECT(rig.update(in, 1.0 / 60.0).rotation.rotate({1, 0, 0}).y < -0.4);
	EXPECT(std::abs(settle(in, 5.0).rotation.rotate({1, 0, 0}).y) < 0.01);

	rig.use(CameraView::Cockpit);
	EXPECT(rig.update(in, 1.0 / 60.0).cut);
	EXPECT(!rig.update(in, 1.0 / 60.0).cut);
	double reach = 0.0;
	const Vec3 rest = settle(in, 3.0).position;
	for (int i = 0; i < 600; ++i)
	{
		in.acceleration = {i % 90 < 45 ? 14.0 : -14.0, i % 70 < 35 ? 14.0 : -14.0, i % 13 < 6 ? 30.0 : -30.0};
		const CameraPose p = rig.update(in, 1.0 / 60.0);
		reach = std::max(reach, length(p.position - rest));
		EXPECT(p.inside);
	}
	SHOW("the head never moves by more than %.1f cm", 100.0 * reach);
	EXPECT(reach < 0.12);
	EXPECT(reach > 0.02);
}

TEST("cameras: an obstacle pulls the camera in at once and lets it out gently")
{
	CameraRig rig;
	rig.setup(makeRS6Cameras());
	CameraInput in;
	in.velocity = {20.0, 0.0, 0.0};
	double before = 0.0, jump = 0.0;
	for (int i = 0; i < 400; ++i)
	{
		const CameraPose free = rig.update(in, 1.0 / 60.0);
		const double open = length(free.position - free.pivot), clear = i >= 100 && i < 200 ? 2.0 : 50.0;
		const double now = length(rig.hold(clear).position - free.pivot);
		EXPECT(now <= std::min(open, clear) + 1e-9);
		if (i > 200) jump = std::max(jump, now - before);
		if (i == 399) EXPECT_NEAR(now, open, 0.02);
		before = now;
	}
	SHOW("on the way out the camera moves by at most %.1f cm per picture", 100.0 * jump);
	EXPECT(jump < 0.40);
}

TEST("easy reverse: brake held at a standstill backs the car up, throttle stops it and sets off again")
{
	TestHost h(makeRS6());
	DriverInput hands;
	RawInput raw;
	const auto drive = [&](double throttle, double brake, double seconds) {
		raw.throttle = throttle;
		raw.brake = brake;
		for (double t = 0; t < seconds; t += h.tick) { hands.apply(raw, h.car.specification(), h.tele(), h.tick, h.controls); h.step(); }
	};
	drive(0.0, 0.0, 0.5);
	drive(0.0, 0.15, 1.0); // a light touch of the brake is only a brake
	EXPECT(h.controls.selector == Selector::Drive);
	drive(0.0, 0.6, 2.5);
	SHOW("after 2.5 s on the brake: %.1f km/h", h.kmh());
	EXPECT(h.controls.selector == Selector::Reverse && h.kmh() < -5.0);
	drive(0.7, 0.0, 4.0);
	SHOW("after 4 s on the throttle: %.1f km/h", h.kmh());
	EXPECT(h.controls.selector == Selector::Drive && h.kmh() > 10.0);
	// Braking from speed stops the car. It does not back up while the pedal is still that of the stop.
	raw.easyReverse = false;
	drive(0.0, 0.8, 5.0);
	EXPECT(h.controls.selector == Selector::Drive && std::abs(h.kmh()) < 0.5);
}
