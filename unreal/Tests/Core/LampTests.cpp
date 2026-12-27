#include "Check.h"
#include "Corniche/Lamps.h"

using namespace corniche;

namespace
{
/** Counts how often a lamp comes on. */
struct Counter
{
	int times = 0;
	bool was = false;
	void see(Real value)
	{
		const bool is = value > 0.5;
		if (is && !was) ++times;
		was = is;
	}
};

template <typename Each>
void run(Lamps& lamps, const LampOrder& order, Real seconds, Real dt, Each each)
{
	for (Real t = 0.0; t < seconds; t += dt) each(lamps.update(order, dt));
}
void run(Lamps& lamps, const LampOrder& order, Real seconds, Real dt = 1.0 / 60.0) { run(lamps, order, seconds, dt, [](const LampState&) {}); }
} // namespace

TEST("lamps: dipped beams follow the light, a bridge does not make them blink")
{
	Lamps lamps;
	LampOrder day, tunnel;
	tunnel.tunnel = true;
	run(lamps, day, 2.0);
	EXPECT(lamps.state().dipped == 0.0 && lamps.state().day == 1.0 && lamps.state().rear == 0.0);
	run(lamps, tunnel, 0.5);
	EXPECT(lamps.state().dipped == 1.0 && lamps.state().rear == 1.0 && lamps.state().day < 0.5);
	run(lamps, day, 2.0); // between two tunnels
	EXPECT(lamps.state().dipped == 1.0);
	run(lamps, day, 2.0);
	EXPECT(lamps.state().dipped == 0.0);
	LampOrder rain;
	rain.rain = 8.0;
	run(lamps, rain, 1.0);
	EXPECT(lamps.state().dipped == 1.0);
}

TEST("lamps: indicators blink 60 to 120 times per minute at any frame rate and go off after the bend")
{
	for (const Real dt : {1.0 / 30.0, 1.0 / 60.0, 1.0 / 144.0})
	{
		Lamps lamps;
		lamps.setup(0.18);
		lamps.indicate(1);
		Counter left, right;
		LampOrder order;
		run(lamps, order, 20.0, dt, [&](const LampState& s) { left.see(s.left); right.see(s.right); });
		EXPECT_NEAR(left.times * 3.0, 90.0, 4.0);
		EXPECT(right.times == 0);
		order.steeringWheel = 2.0;
		run(lamps, order, 1.0, dt);
		order.steeringWheel = 0.1;
		run(lamps, order, 0.2, dt);
		Counter after;
		run(lamps, order, 3.0, dt, [&](const LampState& s) { after.see(s.left); });
		EXPECT(after.times == 0);
	}
	Lamps lamps;
	lamps.toggleHazard();
	Counter left, right;
	run(lamps, LampOrder(), 3.9, 1.0 / 60.0, [&](const LampState& s) { left.see(s.left); right.see(s.right); EXPECT(s.leftArrow == s.rightArrow); });
	EXPECT(left.times == 6 && right.times == 6);
}

TEST("lamps: an indicator fills from one end to the other")
{
	Lamps lamps;
	lamps.setup(0.20);
	lamps.indicate(-1);
	run(lamps, LampOrder(), 0.099, 0.001);
	EXPECT_NEAR(lamps.state().right, 0.5, 0.02);
	run(lamps, LampOrder(), 0.15, 0.001);
	EXPECT(lamps.state().right == 1.0);
}

TEST("lamps: brakes, and the flashes of an emergency stop")
{
	Lamps lamps;
	LampOrder order;
	order.speed = 30.0;
	order.brake = 0.3;
	order.deceleration = 3.0;
	Counter soft, hard;
	run(lamps, order, 3.0, 1.0 / 120.0, [&](const LampState& s) { soft.see(s.brake); });
	EXPECT(soft.times == 1);
	order.brake = 1.0;
	order.deceleration = 9.5;
	run(lamps, order, 3.0, 1.0 / 120.0, [&](const LampState& s) { hard.see(s.brake); });
	EXPECT_NEAR(hard.times / 3.0, Lamps::kFlashes, 1.0); // the regulation asks for 4 per second, give or take one
	order.deceleration = 1.0;
	run(lamps, order, 0.2);
	EXPECT(lamps.state().brake == 1.0);
	order.brake = 0.0;
	order.reverse = true;
	run(lamps, order, 0.2);
	EXPECT(lamps.state().brake == 0.0 && lamps.state().reverse == 1.0);
	// In town a hard stop does not flash.
	Lamps slow;
	order = LampOrder();
	order.speed = 10.0;
	order.brake = 1.0;
	order.deceleration = 9.5;
	Counter town;
	run(slow, order, 1.0, 1.0 / 60.0, [&](const LampState& s) { town.see(s.brake); });
	EXPECT(town.times == 1);
}
