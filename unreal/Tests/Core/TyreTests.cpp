#include "Check.h"
#include "Corniche/VehicleSpec.h"

using namespace corniche;

namespace
{
struct Forces { Real x, y, aligning, saturation; };

Forces steady(const TyreSpec& t, Real load, Real kappa, Real alpha, Real camber = 0.0, Real friction = 1.0)
{
	Forces f{};
	Tyre::steadyForces(t, load, kappa, std::tan(alpha), camber, friction, 1.0, 0.0, f.x, f.y, f.aligning, f.saturation);
	return f;
}
} // namespace

TEST("tyre: grip peaks at a plausible slip and falls beyond it")
{
	for (const VehicleSpec& car : {makeRS6(), makeSVJ()})
		for (const AxleSpec& axle : car.axles)
		{
			const TyreSpec& t = axle.tyre;
			Real bestX = 0.0, atX = 0.0, bestY = 0.0, atY = 0.0;
			for (Real s = 0.002; s < 0.6; s += 0.001)
			{
				const Real x = steady(t, t.nominalLoad, s, 0.0).x, y = steady(t, t.nominalLoad, 0.0, s).y;
				if (x > bestX) { bestX = x; atX = s; }
				if (y > bestY) { bestY = y; atY = s; }
			}
			SHOW("%s: peak %.2f at slip %.3f, %.2f at %.1f deg", car.name, bestX / t.nominalLoad, atX, bestY / t.nominalLoad, atY / kDeg);
			EXPECT_NEAR(bestX / t.nominalLoad, t.gripX, 0.01);
			EXPECT_NEAR(bestY / t.nominalLoad, t.gripY, 0.01);
			EXPECT(atX > 0.05 && atX < 0.16);
			EXPECT(atY > 4.0 * kDeg && atY < 11.0 * kDeg);
			EXPECT(steady(t, t.nominalLoad, 1.0, 0.0).x < 0.93 * bestX);
			EXPECT(steady(t, t.nominalLoad, 1.0, 0.0).x > 0.60 * bestX);
		}
}

TEST("tyre: the slope at the origin is the stiffness of the data sheet")
{
	const TyreSpec t = makeRS6().axles[0].tyre;
	EXPECT_NEAR(steady(t, t.nominalLoad, 1e-4, 0.0).x / 1e-4, t.slipStiffness * t.nominalLoad, 0.01 * t.slipStiffness * t.nominalLoad);
	EXPECT_NEAR(steady(t, t.nominalLoad, 0.0, 1e-4).y / 1e-4, t.corneringStiffness * t.nominalLoad, 0.01 * t.corneringStiffness * t.nominalLoad);
}

TEST("tyre: braking and cornering share one friction budget")
{
	const TyreSpec t = makeSVJ().axles[0].tyre;
	const Real n = t.nominalLoad;
	Real pure = 0.0;
	for (Real a = 0.02; a < 0.3; a += 0.002) pure = std::max(pure, steady(t, n, 0.0, a).y);
	for (Real kappa = -0.4; kappa <= 0.4; kappa += 0.02)
		for (Real alpha = -0.4; alpha <= 0.4; alpha += 0.02)
		{
			const Forces f = steady(t, n, kappa, alpha);
			const Real use = std::hypot(f.x / (t.gripX * n), f.y / (t.gripY * n));
			EXPECT(use <= 1.005);
			EXPECT(f.x * kappa >= -1e-9 && f.y * std::tan(alpha) >= -1e-9);
		}
	// Full braking leaves little for turning.
	EXPECT(std::abs(steady(t, n, -0.5, 4.0 * kDeg).y) < 0.45 * pure);
}

TEST("tyre: grip per newton falls as the load grows, and the steering goes light at the limit")
{
	const TyreSpec t = makeRS6().axles[0].tyre;
	const auto peak = [&](Real load) { Real best = 0.0; for (Real a = 0.02; a < 0.4; a += 0.002) best = std::max(best, steady(t, load, 0.0, a).y / load); return best; };
	EXPECT(peak(3000) > peak(6000) && peak(6000) > peak(9000));
	Real strongest = 0.0, atStrongest = 0.0, atGrip = 0.0, bestGrip = 0.0;
	for (Real a = 0.002; a < 0.3; a += 0.001)
	{
		const Forces f = steady(t, t.nominalLoad, 0.0, a);
		if (-f.aligning > strongest) { strongest = -f.aligning; atStrongest = a; }
		if (f.y > bestGrip) { bestGrip = f.y; atGrip = a; }
	}
	SHOW("self-aligning torque peaks at %.1f deg (%.0f Nm), grip at %.1f deg", atStrongest / kDeg, strongest, atGrip / kDeg);
	EXPECT(atStrongest < 0.75 * atGrip);
}

TEST("tyre: water costs grip, speed on standing water costs all of it")
{
	const TyreSpec t = makeSVJ().axles[1].tyre;
	Real plane = 0.0;
	const Real dry = Tyre::wetGrip(t, SurfaceKind::Asphalt, 0.0, 30.0, 5000, plane);
	const Real damp = Tyre::wetGrip(t, SurfaceKind::Asphalt, 0.3, 15.0, 5000, plane);
	const Real puddleSlow = Tyre::wetGrip(t, SurfaceKind::Asphalt, 5.0, 12.0, 5000, plane);
	EXPECT(plane < 0.01);
	const Real puddleFast = Tyre::wetGrip(t, SurfaceKind::Asphalt, 5.0, 38.0, 5000, plane);
	SHOW("dry %.2f, damp %.2f, puddle at 43 km/h %.2f, puddle at 137 km/h %.2f (%.0f %% on water)", dry, damp, puddleSlow, puddleFast, plane * 100);
	EXPECT_NEAR(dry, 1.0, 0.0);
	EXPECT(damp < 0.85 && damp > 0.6);
	EXPECT(puddleFast < 0.25);
	const Real paint = Tyre::wetGrip(t, SurfaceKind::RoadPaint, 0.5, 15.0, 5000, plane);
	EXPECT(paint < damp);
}

TEST("tyre: relaxation gives the same force whatever the step, and builds over the relaxation length")
{
	const TyreSpec t = makeRS6().axles[0].tyre;
	const auto settle = [&](Real dt, Real time) {
		TyreState s;
		TyreContact c;
		c.load = t.nominalLoad;
		c.vx = 20.0;
		c.vy = -20.0 * std::tan(2.0 * kDeg);
		c.rollingSpeed = 20.0;
		for (Real clock = 0.0; clock < time - 1e-9; clock += dt) Tyre::step(t, s, c, dt);
		return s.fy;
	};
	const Real end = settle(1.0 / 960, 0.5);
	const Real early = settle(1.0 / 9600, t.relaxationY / 20.0);
	EXPECT(early / end > 0.55 && early / end < 0.72); // 1 - 1/e after one length
	EXPECT_NEAR(settle(1.0 / 480, 0.5), end, 0.002 * end);
	EXPECT_NEAR(settle(1.0 / 9600, 0.02), settle(1.0 / 960, 0.02), 0.06 * end);
}

TEST("tyre: temperature climbs when sliding, settles when rolling, never runs away")
{
	const TyreSpec t = makeSVJ().axles[1].tyre;
	TyreState s;
	s.surfaceTemperature = s.bodyTemperature = 25.0;
	s.slidePower = 0.0;
	for (int i = 0; i < 120 * 1200; ++i) Tyre::stepTemperature(t, s, 36.0, 5000, 25, 35, 0, 1.0 / 120);
	const Real cruise = s.surfaceTemperature;
	s.slidePower = 60000.0;
	for (int i = 0; i < 120 * 5; ++i) Tyre::stepTemperature(t, s, 36.0, 5000, 25, 35, 0, 1.0 / 120);
	const Real hot = s.surfaceTemperature;
	for (int i = 0; i < 120 * 600; ++i) Tyre::stepTemperature(t, s, 36.0, 5000, 25, 35, 0, 1.0 / 120);
	EXPECT(s.surfaceTemperature <= 320.0 && s.surfaceTemperature > hot);
	SHOW("20 min at 130 km/h: %.0f C, after a 5 s slide at 60 kW: %.0f C", cruise, hot);
	EXPECT(cruise > 35 && cruise < 80);
	EXPECT(hot > cruise + 40);
	EXPECT(Tyre::temperatureGrip(t, t.bestTemperature) > 0.999);
	EXPECT(Tyre::temperatureGrip(t, 15.0) < 0.88);
}
