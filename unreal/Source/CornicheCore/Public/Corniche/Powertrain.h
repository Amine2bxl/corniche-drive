// Engine, launch device, gearbox, differentials and brakes, solved together. The rotating masses are joined by bounded constraints (a clutch slips when its torque
// limit is reached, a brake holds a stopped wheel), solved with projected Gauss-Seidel at every sub-step.
#pragma once

#include "Corniche/VehicleSpec.h"

namespace corniche
{
enum class Selector : signed char { Reverse = -1, Neutral = 0, Drive = 1, Manual = 2 };

struct PowertrainInput
{
	Real throttle = 0.0;             // driver demand, 0 to 1
	Real brakePedal = 0.0;           // tells the gearbox that the driver holds the car
	Selector selector = Selector::Drive;
	bool shiftUp = false, shiftDown = false; // requests, true during one tick
	DriveMode mode = DriveMode::Sport;
	bool launchArmed = false;
	Real speed = 0.0;                // m/s along the car
	Real lateralAcceleration = 0.0;  // m/s²
	/** From the assists. */
	Real torqueLimit = 1.0;          // share of the torque the assists allow
	bool declutch = false;           // ABS at work: the engine must not hold the wheels back
	Real couplingShare = 0.0;        // 0 to 1: how far the front coupling is closed
	Real vectoring = 0.0;            // -1 to 1: positive pushes the left rear wheel
	bool ignition = true;            // false: no spark, no fuel, no starter
	std::array<Real, kWheels> brakeTorque{};   // Nm available at each wheel, already limited by ABS
	std::array<Real, kWheels> rollingTorque{}; // Nm of rolling resistance and bearing drag, always against the rotation
	std::array<Real, kWheels> tyreTorque{};    // Nm applied by the road on each wheel, positive speeds it up
};

struct PowertrainState
{
	Real engineSpeed = 0.0;          // rad/s
	Real inputSpeed = 0.0;
	Real outputSpeed = 0.0;
	std::array<Real, kWheels> wheelSpeed{};

	Real charge = 0.0;               // share of the full cylinder filling
	Real boost = 0.0;                // 0 to 1
	Real engineTorque = 0.0;         // Nm at the crankshaft, net
	Real indicatedLoad = 0.0;        // 0 to 1, combustion share: what the sound follows
	bool fuelCut = false;
	bool limiter = false;
	bool running = true;             // the cylinders fire: otherwise the engine stands still, or the starter turns it
	Real starter = 0.0;              // 1 while the starter turns the engine

	int gear = 0;                    // engaged: -1 reverse, 0 neutral
	int targetGear = 0;
	bool shifting = false;
	Real shiftProgress = 0.0;
	Real clutchTorque = 0.0;         // through the launch device
	Real lockUp = 0.0;               // converter clutch or dry clutch closure, 0 to 1
	Real shaftTwist = 0.0;           // rad
	Real shaftTorque = 0.0;          // Nm at the gearbox output
	std::array<Real, kWheels> brakeApplied{};  // Nm really used by the brakes, signed
	std::array<Real, kWheels> driveTorque{};   // Nm sent to each wheel by the driveline
	Real engineAcceleration = 0.0;   // rad/s²
	std::array<Real, kWheels> wheelAcceleration{};
};

class CORNICHECORE_API Powertrain
{
public:
	void setup(const VehicleSpec& inSpec);
	void reset(Real speed);
	/** One sub-step. */
	void step(const PowertrainInput& input, Real dt);

	const PowertrainState& state() const { return s; }
	PowertrainState& mutableState() { return s; }
	/** Overall ratio between crankshaft and wheels for a gear. */
	Real overallRatio(int gear) const;
	Real engineRpm() const { return s.engineSpeed * kRadPerSecToRpm; }
	/** Highest net torque the engine can give at a speed, Nm. */
	Real fullTorque(Real rpm) const { return spec ? spec->engine.fullTorque.at(rpm) : 0.0; }
	Real frictionTorque(Real rpm) const;

private:
	struct Row
	{
		std::array<Real, 7> j{};
		Real lo = 0.0, hi = 0.0;     // impulse bounds
		Real softness = 0.0, bias = 0.0;
		Real inverseMass = 0.0;
		Real impulse = 0.0;
	};
	enum RowIndex { RowClutch, RowGearA, RowGearB, RowShaft, RowCentre, RowRearLock, RowFrontLock, RowBrake0, RowCount = RowBrake0 + kWheels };

	void updateEngine(const PowertrainInput& input, Real demand, Real dt);
	void updateGearbox(const PowertrainInput& input, Real dt);
	void chooseGear(const PowertrainInput& input, Real dt);
	void requestGear(int gear);
	Real dryClutchCapacity(const PowertrainInput& input, Real dt);
	Real lockUpCapacity(const PowertrainInput& input, Real dt);
	/** Torque the pump takes from the engine; `outTurbine` is what reaches the gearbox. */
	Real converterTorque(Real& outTurbine) const;
	Real roadRpm(int gear, Real speed) const;

	const VehicleSpec* spec = nullptr;
	PowertrainState s;
	std::array<Row, RowCount> rows;

	// Gearbox sequence.
	Real shiftClock = 0.0, shiftLength = 0.0;
	Real sinceShift = 10.0, sinceDown = 10.0, sinceLift = 10.0;
	Real capacityA = 0.0, capacityB = 0.0;
	Real torqueCut = 1.0;
	Real matchSpeed = 0.0;           // engine speed wanted during a downshift, 0 = none
	int gearA = 0, gearB = 0;
	Real limiterClock = 0.0;
	Real idleIntegral = 0.0;
	Real starterClock = 0.0;         // seconds that the starter has been turning
	Real sinceStart = 60.0;          // seconds since the first combustion
	Real clutchFeed = 0.0;           // Nm the launch clutch can carry right now
	bool clutchLocked = false;
	bool downshift = false;
	Real handover = 0.0;             // Nm through the launch device when the shift began
};
} // namespace corniche
