// What stands between the player and the car: the curtain while the world gets ready, and the black moment in which a car that is lost comes back to the road.
// Only the decisions are here. The host says what it still has to load and where the car is; it draws the curtain and moves the car.
#pragma once

#include "Corniche/Math.h"

namespace corniche
{
/** Hides the world until there is ground under the car, nothing is left to prepare and the pictures come evenly. */
class CORNICHECORE_API Curtain
{
public:
	/** Seconds of even pictures before it opens. */
	static constexpr Real kCalm = 1.0;
	/** Seconds after the last work, when the pictures never become even: a slow machine is no reason to wait for ever. */
	static constexpr Real kEnough = 8.0;
	/** Seconds without any progress. */
	static constexpr Real kStuck = 60.0;
	/** Seconds in all. */
	static constexpr Real kLongest = 1800.0;

	void close() { *this = Curtain(); }
	/** Once per picture. `standing`: the car has ground under its wheels; `work`: pieces of anything that the host still has to load or compile. */
	void update(bool standing, Real work, Real dt);
	/** The player may drive. */
	bool isOpen() const { return opened; }
	/** It opened although not everything was ready. */
	bool gaveUp() const { return tired; }
	/** 1 while it hides everything, 0 once it is gone. */
	Real shade() const { return cover; }

private:
	bool opened = false, tired = false, stood = false;
	Real cover = 1.0, calm = 0.0, idle = 0.0, stuck = 0.0, all = 0.0;
	Real mark = -1.0;                // work left when something last moved
};

/** Brings back a car that has fallen into the sea, or out of the world. */
class CORNICHECORE_API Rescue
{
public:
	/** Seconds that the player may watch the car sink. */
	static constexpr Real kPatience = 3.5;
	/** Metres that it goes further back when the same place has swallowed the car twice. */
	static constexpr Real kFurther = 60.0;

	struct Where
	{
		bool onRoad = false;             // on its wheels on the road
		Real along = 0.0;                // metres along the road, when it is there
		bool inSea = false;              // too deep to drive out
		bool gone = false;               // below everything
	};
	/** Once per picture. True when the car has to be put back on the road at `distance()`; the host then calls `placed()`, or is asked again at the next picture. */
	bool update(const Where& where, Real dt);
	/** The car is on the road again, brought back by this or by the player. */
	void placed();
	/** Last place on the road that was good, metres along it. */
	Real distance() const { return good; }
	void setDistance(Real along) { good = along; }
	/** 1 when the picture is black. */
	Real shade() const { return cover; }

private:
	enum class Phase : unsigned char { Driving, Closing, Black, Opening };
	Phase phase = Phase::Driving;
	Real good = 0.0, cover = 0.0, lost = 0.0, waiting = 0.0;
	Real since = 1.0e6;              // seconds since the car was brought back
};
} // namespace corniche
