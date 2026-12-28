// From hands to controls: shaping of keyboard, pad and wheel input for a human, and an autopilot that drives the road for performance runs and tests.
#pragma once

#include "Corniche/Route.h"
#include "Corniche/Vehicle.h"

namespace corniche
{
enum class InputDevice : unsigned char { Keyboard, Pad, Wheel };

struct RawInput
{
	Real throttle = 0.0, brake = 0.0, handbrake = 0.0; // 0 to 1
	Real steer = 0.0;                // -1 right to +1 left
	InputDevice device = InputDevice::Pad;
	/** 0 = none, 1 = strong help to catch a slide. */
	Real steeringHelp = 0.5;
	/** Holding the brake at a standstill engages reverse, and the pedals then swap. */
	bool easyReverse = true;
};

class CORNICHECORE_API DriverInput
{
public:
	void reset() { steer = throttle = brake = held = 0.0; }
	/** Writes throttle, brake, steer and handbrake of `controls`, and the selector when `easyReverse` changes the direction. */
	void apply(const RawInput& raw, const VehicleSpec& spec, const Telemetry& car, Real dt, Controls& controls);

private:
	Real steer = 0.0, throttle = 0.0, brake = 0.0;
	Real held = 0.0;                 // seconds the pedal of the other direction has been held at a standstill
};

struct AutopilotStyle
{
	Real lateral = 5.5;              // m/s² used in bends
	Real braking = 5.0;              // m/s²
	Real accelerating = 5.0;         // m/s²
	Real topSpeed = 36.0;            // m/s
	/** Position across the road, as a share of the half width. Negative = right-hand lane. */
	Real lane = -0.42;
	/** How far the line may leave that position to round off a bend, metres. */
	Real freedom = 0.65;
};

/** What the autopilot follows at each route point. */
struct LinePoint
{
	float offset = 0.0f;             // metres to the left of the centre line
	float curvature = 0.0f;          // of the driven line, 1/m
	float speed = 0.0f;              // m/s
};

class CORNICHECORE_API Autopilot
{
public:
	/**
	 * Works out the line and the speeds, one LinePoint per route point. The survey of a road has small kinks that no driver follows: the line is the smoothest one that stays
	 * in its lane. Speeds come from its bends first, then from the braking before them, then from the acceleration out of them.
	 */
	static void plan(const Route& route, const AutopilotStyle& style, LinePoint* line);

	void begin(const Route& inRoute, const LinePoint* inLine, const AutopilotStyle& inStyle);
	void drive(const VehicleSpec& spec, const ChassisState& body, const Telemetry& car, Real dt, Controls& controls);
	/** Never faster than that, whatever the road allows: there is somebody in front. */
	void limit(Real speed) { allowed = std::max(0.0, speed); }

	const Route::Projection& where() const { return place; }
	Real wantedSpeed() const { return target; }
	/** Metres travelled along the road since `begin`. */
	Real travelled() const { return covered; }
	/** Metres to the left of the wanted line. */
	Real laneError() const { return offLine; }

private:
	LinePoint lineAt(Real distance) const;

	Route route;
	const LinePoint* line = nullptr;
	AutopilotStyle style;
	Route::Projection place;
	int hint = -1;
	Real covered = 0.0, target = 0.0, offLine = 0.0, speedIntegral = 0.0;
	Real lastPedal = 0.0, wheel = 0.0;
	Real allowed = 1.0e3;
};
} // namespace corniche
