// The runs of a road test: launch, quarter mile, 0 to 200 km/h, full stop from 100. The same driver and the same stopwatch serve inside Unreal and on the bench below, so that any
// difference between the two comes from the engine around the car and not from the way it was driven.
#pragma once

#include "Corniche/Vehicle.h"

namespace corniche
{
struct StraightResult
{
	Real to100 = 0.0, to200 = 0.0;   // s
	Real quarter = 0.0;              // s for 402.336 m
	Real quarterSpeed = 0.0;         // km/h
	Real stop = 0.0;                 // m from 100 km/h
	Real drift = 0.0;                // m, largest distance to the line
	Real top = 0.0;                  // km/h reached before the brakes
	bool finished = false;
};

/** Drives one run: tyres warmed, launch control, full throttle until 200 km/h and the quarter mile are behind, then the brakes until the car stands still. */
class CORNICHECORE_API StraightRun
{
public:
	void begin(const ChassisState& body);
	/** Before each tick. */
	void drive(const ChassisState& body, const Telemetry& car, Real dt, Controls& controls);
	const StraightResult& result() const { return found; }

private:
	enum class Phase : unsigned char { Settle, Launch, Stop, Done };
	StraightResult found;
	Phase phase = Phase::Settle;
	Vec3 start{}, forward{1.0, 0.0, 0.0};
	Vec3 last{};
	Real clock = 0.0, lastSpeed = 0.0, lastWay = 0.0, brakedAt = -1.0;
};

/** A flat road without an engine: the reference for the same run inside Unreal. */
class CORNICHECORE_API FlatBench
{
public:
	void setup(const VehicleSpec& spec, Real tyreTemperature);
	void step(const Controls& controls, Real dt);
	const ChassisState& body() const { return state; }
	const Vehicle& vehicle() const { return car; }

private:
	Vehicle car;
	ChassisState state;
	Environment environment;
};

CORNICHECORE_API StraightResult benchStraight(const VehicleSpec& spec, Real tyreTemperature, Real dt);
} // namespace corniche
