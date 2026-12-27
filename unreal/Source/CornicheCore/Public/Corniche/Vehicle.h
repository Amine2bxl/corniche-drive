// The complete car: chassis with six degrees of freedom, four unsprung masses, four wheels, driveline, aerodynamics, brakes and assists.
//
// The host owns the rigid body (Chaos in Unreal, a few lines in the tests). At a fixed rate it gives the core the state of that body and the ground under each wheel;
// the core integrates its own copy with much shorter sub-steps and returns the average force and torque over the tick, gravity included.
// The host therefore keeps collisions, and the stiff parts of a car (tyres, brakes, wheel hop) never see the host's time step.
#pragma once

#include "Corniche/Assists.h"
#include "Corniche/Powertrain.h"
#include "Corniche/Water.h"

namespace corniche
{
struct ChassisState
{
	Vec3 position{};                 // centre of mass, metres
	Quat rotation{};
	Vec3 velocity{};                 // m/s
	Vec3 angularVelocity{};          // rad/s, world axes
};

struct Environment
{
	Real airTemperature = 28.0, roadTemperature = 38.0; // degrees C
	Real airDensity = 1.17;          // kg/m³
	Vec3 wind{};                     // m/s
	/** Height of the surface of the sea, metres. Far below everything means that there is none. */
	Real seaLevel = -1.0e6;
};

struct Controls
{
	Real throttle = 0.0, brake = 0.0, handbrake = 0.0; // 0 to 1
	Real steer = 0.0;                // -1 right to +1 left
	Selector selector = Selector::Drive;
	bool shiftUp = false, shiftDown = false; // true for one tick
	DriveMode mode = DriveMode::Sport;
	StabilityMode stability = StabilityMode::On;
	bool launchControl = false;
	bool ignition = true;            // the driver wants the engine to run: when it stands still the starter turns it
};

struct WheelTelemetry
{
	Real travel = 0.0;               // metres, positive in bump
	Real steer = 0.0;                // rad
	Real camber = 0.0;               // rad, positive when the top leans left
	Real spin = 0.0;                 // rad, continuous
	Real spinSpeed = 0.0;            // rad/s
	Real load = 0.0;                 // N
	Real deflection = 0.0;           // metres of tyre squash
	Real fx = 0.0, fy = 0.0;
	Real slipRatio = 0.0, slipAngle = 0.0;
	Real saturation = 0.0;           // 1 = grip peak
	Real slideSpeed = 0.0, slidePower = 0.0;
	Real temperature = 60.0;
	Real aquaplaning = 0.0;
	Real discTemperature = 60.0;
	Real brakePressure = 0.0;
	Real contactSpeed = 0.0;
	bool grounded = false;
	SurfaceKind surface = SurfaceKind::Asphalt;
	Real waterMm = 0.0;
	Vec3 contactPoint{}, contactNormal{0.0, 0.0, 1.0};
};

struct Telemetry
{
	std::array<WheelTelemetry, kWheels> wheels{};
	Real speed = 0.0;                // m/s, forward
	Real lateralSpeed = 0.0;
	Vec3 acceleration{};             // m/s² in car axes, what an accelerometer feels minus gravity at rest
	Real yawRate = 0.0;
	Real engineRpm = 0.0, engineTorque = 0.0, engineLoad = 0.0, boost = 0.0;
	Real filling = 0.0;              // share of the full cylinder filling, whether or not the fuel burns
	Real shaftTorque = 0.0, clutchTorque = 0.0;
	int gear = 0, targetGear = 0;
	bool shifting = false, limiter = false, fuelCut = false;
	bool absActive = false, tractionActive = false, stabilityActive = false;
	Real steeringTorque = 0.0;       // Nm at the steering wheel, positive pulls to the left
	Real activeAero = 0.0;           // 0 closed, 1 open
	Real downforce = 0.0, drag = 0.0; // N
	Real powerAtWheels = 0.0;        // W
	bool engineRunning = true;
	Real starter = 0.0;              // 1 while the starter turns the engine
	Real underWater = 0.0;           // share of the body below the surface of the sea
	Real flooded = 0.0;              // share of the cabin that is full of water
	Real splashPower = 0.0;          // W that the sea takes from the car, average over the tick
	bool drowned = false;            // the engine has swallowed water
	int substeps = 0;
};

class CORNICHECORE_API Vehicle
{
public:
	/** Rate of the inner integration, Hz. */
	static constexpr Real kInnerRate = 960.0;

	void setup(const VehicleSpec& inSpec);
	/** Puts the car at rest on its wheels (or rolling at `speed`) with its reference point on the road. Returns the chassis state for the host. */
	ChassisState place(const Vec3& roadPoint, const Vec3& roadNormal, Real yaw, Real speed = 0.0);
	/** Same as `place` for the internal state only: the host keeps its own body. */
	void reset(Real speed);

	struct Probe
	{
		Vec3 origin;                 // start of the ground query
		Vec3 direction;              // unit, downwards
		Real length;
		Real radius;                 // for a swept shape
	};
	Probe wheelProbe(int wheel, const ChassisState& chassis) const;

	struct Wrench
	{
		Vec3 force;                  // N, world axes, at the centre of mass
		Vec3 torque;                 // Nm, world axes
	};
	Wrench tick(const ChassisState& chassis, const Controls& controls, const std::array<GroundSample, kWheels>& ground, const Environment& environment, Real dt);

	const Telemetry& telemetry() const { return out; }
	const VehicleSpec& specification() const { return spec; }
	const PowertrainState& powertrain() const { return drive.state(); }
	const Assists& assists() const { return help; }
	const Flotation& flotation() const { return sea; }
	/** Wheel centre in the car's axes for a travel of zero. */
	Vec3 hubPosition(int wheel) const;
	/** World torque for a change of angular velocity, with the inertia of this car. */
	Vec3 inertiaTimes(const Quat& rotation, const Vec3& omega) const;
	void setTyreTemperature(Real celsius);
	/** Fine unevenness of the road under the tyres, on by default. */
	void setRoadUnevenness(bool enabled) { roughRoad = enabled; }

private:
	struct WheelInternal
	{
		Real travel = 0.0, travelRate = 0.0;
		Real springPreload = 0.0;
		Real roughness = 0.0;
		TyreState tyre;
		Real discTemperature = 60.0;
		Real spin = 0.0;
		Vec3 hubWorld{};
		bool hubKnown = false;
	};

	void substep(ChassisState& body, const Controls& controls, const std::array<GroundSample, kWheels>& ground, const Environment& environment, bool wet, Real dt);
	void updateSteering(const Controls& controls, Real speed, Real dt);

	VehicleSpec spec;
	Powertrain drive;
	Assists help;
	Flotation sea;
	std::array<WheelInternal, kWheels> wheels;
	Telemetry out;
	Real rack = 0.0;                 // -1 to 1
	Real rearRack = 0.0;             // rad
	Real aero = 0.0;
	bool launchLatched = false;
	bool roughRoad = true;
	Vec3 lastAcceleration{};
};

/** Height of the fine unevenness of a road at a point, metres. The spectrum follows ISO 8608 between 0.35 m and 20 m. `rms` scales it. */
CORNICHECORE_API Real roadUnevenness(Real x, Real y, Real rms);
} // namespace corniche
