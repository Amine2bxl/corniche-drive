#include "Corniche/Lamps.h"

namespace corniche
{
namespace
{
/** Diodes answer at once; a few hundredths of a second keep them from flickering in a film of 60 pictures. */
Real towards(Real value, Real target, Real dt, Real seconds) { return value + clampReal(target - value, -dt / seconds, dt / seconds); }
} // namespace

void Lamps::indicate(int side)
{
	stalk = side == stalk ? 0 : side;
	furthest = 0.0;
	clock = 0.0;
}

const LampState& Lamps::update(const LampOrder& order, Real dt)
{
	dt = clampReal(dt, 0.0, 0.25);

	// Dark for a moment: the lamps come on. Light for longer: they go off again, so that a bridge does not make them blink.
	const bool isDark = order.night > 0.35 || order.tunnel || order.rain > 4.0, isLight = order.night < 0.25 && !order.tunnel && order.rain < 2.0;
	dark = isDark ? dark + dt : 0.0;
	light = isLight ? light + dt : 0.0;
	if (dark > 0.15) dippedOn = true;
	else if (light > 3.0) dippedOn = false;
	now.dipped = towards(now.dipped, dippedOn ? 1.0 : 0.0, dt, 0.12);
	now.high = towards(now.high, highBeam ? 1.0 : 0.0, dt, 0.10);
	now.day = towards(now.day, dippedOn ? 0.35 : 1.0, dt, 0.12);
	now.rear = towards(now.rear, dippedOn ? 1.0 : 0.0, dt, 0.10);
	now.reverse = towards(now.reverse, order.reverse ? 1.0 : 0.0, dt, 0.05);

	// The stalk goes back once the steering wheel has been turned its way and returns.
	if (stalk != 0)
	{
		const Real turned = order.steeringWheel * stalk;
		furthest = std::max(furthest, turned);
		if (furthest > 0.9 && turned < 0.35 * furthest) stalk = 0;
	}

	// Lit first, then dark: a tap on the stalk shows at once.
	clock += dt;
	const bool lit = std::fmod(clock * kBlinks, 1.0) < 0.5;
	const bool leftLit = lit && (hazard || stalk > 0), rightLit = lit && (hazard || stalk < 0);
	now.left = leftLit ? std::min(1.0, now.left + dt / fillTime) : towards(now.left, 0.0, dt, 0.03);
	now.right = rightLit ? std::min(1.0, now.right + dt / fillTime) : towards(now.right, 0.0, dt, 0.03);
	now.leftArrow = leftLit;
	now.rightArrow = rightLit;

	// Hard braking from more than 50 km/h.
	const bool pressed = order.brake > 0.03;
	if (!emergency && pressed && order.speed > 50.0 / 3.6 && order.deceleration >= kHard)
	{
		emergency = true;
		flashClock = 0.0;
	}
	else if (emergency && (!pressed || order.deceleration < kGentle)) emergency = false;
	flashClock += dt;
	const bool shown = pressed && (!emergency || std::fmod(flashClock * kFlashes, 1.0) < 0.5);
	now.brake = towards(now.brake, shown ? 1.0 : 0.0, dt, 0.03);
	return now;
}
} // namespace corniche
