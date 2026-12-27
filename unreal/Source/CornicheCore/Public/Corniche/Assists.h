// ABS, electronic brake distribution, traction control, stability control, torque vectoring, front coupling and launch control.
// They only see what sensors would give them and only act through brake pressure, engine torque and clutches.
#pragma once

#include "Corniche/VehicleSpec.h"

namespace corniche
{
enum class StabilityMode : unsigned char { On, Sport, Off };

struct AssistInput
{
	Real speed = 0.0;                // m/s, forward
	Real lateralSpeed = 0.0;         // m/s, to the left
	Real yawRate = 0.0;              // rad/s, positive to the left
	Real lateralAcceleration = 0.0;  // m/s²
	Real steer = 0.0;                // rad at the road wheels, front minus rear
	std::array<Real, kWheels> rollingSpeed{}; // m/s, wheel speed times rolling radius
	std::array<Real, kWheels> hubSpeed{};     // m/s of the hub along the wheel
	std::array<Real, kWheels> load{};
	Real grip = 1.0;                 // friction the tyres can find, from the slip history in a real car
	Real throttle = 0.0, brake = 0.0, handbrake = 0.0;
	DriveMode mode = DriveMode::Sport;
	StabilityMode stability = StabilityMode::On;
	bool launch = false;
	int gear = 0;
};

struct AssistOutput
{
	std::array<Real, kWheels> pressure{};     // share of full brake pressure at each wheel
	Real torqueLimit = 1.0;
	bool declutch = false;           // opens the drive so that ABS works on free wheels
	Real couplingShare = 0.0;
	Real vectoring = 0.0;            // positive pushes the left rear wheel
	std::array<bool, kWheels> abs{};
	bool traction = false;
	bool stability = false;
};

class CORNICHECORE_API Assists
{
public:
	void setup(const VehicleSpec& inSpec);
	void reset();
	const AssistOutput& step(const AssistInput& input, Real dt);
	const AssistOutput& output() const { return out; }
	/** Yaw rate the driver asks for, rad/s. Exposed for tests and telemetry. */
	Real wantedYawRate() const { return referenceYaw; }

private:
	void stepStability(const AssistInput& input, Real dt);
	void stepBrakes(const AssistInput& input, Real dt);
	void stepTraction(const AssistInput& input, Real dt);

	const VehicleSpec* spec = nullptr;
	AssistOutput out;
	Real line = 0.0;                           // master cylinder pressure
	std::array<Real, kWheels> request{};       // added by stability and traction control
	std::array<Real, kWheels> lastSlip{}, slipRate{};
	std::array<Real, kWheels> absClock{};      // time since the last pressure release
	Real referenceYaw = 0.0;
	Real stabilityLimit = 1.0;
	Real tractionBase = 1.0;                   // slow part of the traction control
	Real lastWorst = 0.0, worstRate = 0.0;
	Real declutchClock = 1.0;
	Real holdPressure = 0.0;
	Real understeer = 0.0;
};
} // namespace corniche
