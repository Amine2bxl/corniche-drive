#include "Corniche/Session.h"

namespace corniche
{
namespace
{
/** A picture that takes longer than this shows that the machine is still busy with something else. */
constexpr Real kEven = 0.10;
/** Seconds that the curtain takes to go away. */
constexpr Real kAway = 1.2;
/** Seconds to black, and back. The picture also stays black for a moment around the car that has moved: what surrounds it appears and the light settles. */
constexpr Real kToBlack = 0.45, kStayBlack = 0.5, kFromBlack = 0.8;
/** Seconds: a car that is lost again so soon has not had its chance. */
constexpr Real kSoon = 20.0;
} // namespace

void Curtain::update(bool standing, Real work, Real dt)
{
	if (opened)
	{
		cover = std::max(0.0, cover - dt / kAway);
		return;
	}
	all += dt;
	// Less work left, or a whole new load of it: something moves. A number that goes up and down on the spot does not count.
	const bool moves = mark < 0.0 || work < mark || work > 1.5 * mark + 10.0 || (standing && !stood);
	stood = standing;
	if (moves) mark = work;
	stuck = moves ? 0.0 : stuck + dt;

	const bool ready = standing && work <= 0.0;
	idle = ready ? idle + dt : 0.0;
	calm = ready && dt < kEven ? calm + dt : 0.0;
	if (calm >= kCalm || idle >= kEnough) opened = true;
	else if (stuck >= kStuck || all >= kLongest) opened = tired = true;
}

bool Rescue::update(const Where& where, Real dt)
{
	since += dt;
	if (phase == Phase::Driving || phase == Phase::Opening)
	{
		if (phase == Phase::Opening)
		{
			waiting += dt;
			if (waiting > kStayBlack) cover = std::max(0.0, cover - dt / kFromBlack);
			if (cover <= 0.0) phase = Phase::Driving;
		}
		if (where.onRoad && !where.inSea) good = where.along;
		lost = where.inSea ? lost + dt : std::max(0.0, lost - dt);
		if (!where.gone && lost < kPatience) return false;
		// The same place swallows it again and again: the road is broken there, or the car comes back in front of the hole.
		if (since < kSoon) good = std::max(0.0, good - kFurther);
		phase = Phase::Closing;
	}
	if (phase == Phase::Closing)
	{
		cover = std::min(1.0, cover + dt / kToBlack);
		if (cover < 1.0) return false;
		phase = Phase::Black;
		waiting = 0.0;
		return true;
	}
	// Still black: the host has not found any ground there. A second later it tries a little further back.
	waiting += dt;
	if (waiting > 1.0) { waiting = 0.0; good = std::max(0.0, good - kFurther); }
	return true;
}

void Rescue::placed()
{
	if (phase != Phase::Driving) { phase = Phase::Opening; since = 0.0; }
	lost = waiting = 0.0;
}
} // namespace corniche
