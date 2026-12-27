// Which lamps of a car are lit. Dipped beams come on by themselves in the dark, in tunnels and under rain; indicators blink together and go off after the bend; hard braking from speed makes the
// brake lamps flash. Rates and limits are those of UN Regulation 48.
#pragma once

#include "Corniche/Math.h"

namespace corniche
{
/** What the lamps have to know at each picture. */
struct LampOrder
{
	Real night = 0.0;                // 0 full day, 1 dark
	Real rain = 0.0;                 // mm/h
	bool tunnel = false;
	Real brake = 0.0;                // pedal, 0 to 1
	bool reverse = false;
	Real speed = 0.0;                // m/s
	Real deceleration = 0.0;         // m/s², positive when the car slows down
	Real steeringWheel = 0.0;        // rad, positive to the left
};

/** 0 = off, 1 = on. */
struct LampState
{
	Real dipped = 0.0, high = 0.0;
	Real day = 1.0;                  // running lamps in front: full in daylight, dimmed beside the dipped beams
	Real rear = 0.0, brake = 0.0, reverse = 0.0;
	Real left = 0.0, right = 0.0;    // share of the indicator that is lit: some of them fill from the middle of the car outwards
	bool leftArrow = false, rightArrow = false; // on the instrument panel
};

class CORNICHECORE_API Lamps
{
public:
	/** `fill`: seconds in which an indicator lights up from one end to the other. */
	void setup(Real fill) { fillTime = std::max(0.02, fill); }
	/** The stalk: 1 left, -1 right. The same way again switches it off. */
	void indicate(int side);
	void toggleHazard() { hazard = !hazard; clock = 0.0; }
	void toggleHighBeam() { highBeam = !highBeam; }
	const LampState& update(const LampOrder& order, Real dt);
	const LampState& state() const { return now; }

	/** Indicators: blinks per second. */
	static constexpr Real kBlinks = 1.5;
	/** Emergency braking: flashes per second, and the braking that starts and ends them, m/s². */
	static constexpr Real kFlashes = 4.0;
	static constexpr Real kHard = 6.0;
	static constexpr Real kGentle = 2.5;

private:
	LampState now;
	Real fillTime = 0.03, clock = 0.0, flashClock = 0.0, dark = 0.0, light = 10.0, furthest = 0.0;
	int stalk = 0;
	bool hazard = false, highBeam = false, dippedOn = false, emergency = false;
};
} // namespace corniche
