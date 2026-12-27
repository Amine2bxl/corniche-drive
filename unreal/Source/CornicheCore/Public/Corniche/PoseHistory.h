// Bridges the fixed physics rate and the changing render rate. Physics pushes one snapshot per tick; the renderer asks for the car at its own time and gets a
// smooth value in between, never a snapshot repeated or skipped. One writer thread, one reader thread, no lock: a ring that the reader empties each frame.
#pragma once

#include "Corniche/SnapshotQueue.h"
#include "Corniche/Vehicle.h"

namespace corniche
{
struct VisualWheel
{
	Real travel = 0.0, steer = 0.0, camber = 0.0, spin = 0.0, spinSpeed = 0.0, deflection = 0.0;
	Real slidePower = 0.0, slideSpeed = 0.0, load = 0.0, discTemperature = 60.0;
	// What the tyre does to the road, for smoke, spray and marks.
	Vec3 contact{}, normal{0.0, 0.0, 1.0}; // world axes
	Real treadTemperature = 60.0, waterMm = 0.0;
	SurfaceKind surface = SurfaceKind::Asphalt;
	bool grounded = false;
};

struct VisualState
{
	Real time = 0.0;
	Vec3 position{};                 // centre of mass
	Quat rotation{};
	Vec3 velocity{}, angularVelocity{}; // m/s and rad/s, world axes
	std::array<VisualWheel, kWheels> wheels{};
	Real engineRpm = 0.0, engineLoad = 0.0, boost = 0.0, speed = 0.0;
	Vec3 acceleration{};
	Real steeringWheel = 0.0;        // rad at the driver's hands
	Real underWater = 0.0;           // share of the body below the surface of the sea
	Real splashPower = 0.0;          // W that the sea takes from the car
};

/** Centre and rotation of a wheel, car axes, from the point of the road between the axles. */
struct WheelPose
{
	Vec3 position{};
	Quat rotation{};                 // of the parts that turn
	Quat upright{};                  // of the parts that only steer and lean: the caliper
};
CORNICHECORE_API WheelPose wheelPose(const VehicleSpec& spec, int wheel, const VisualWheel& shown);
/** Centre of mass from the same point. */
CORNICHECORE_API Vec3 centreOfMass(const VehicleSpec& spec);

class CORNICHECORE_API PoseHistory
{
public:
	/** Snapshots kept by the reader. */
	static constexpr unsigned kKept = 16;

	/** Reader thread, while no physics is running. */
	void clear();
	/** Physics thread. Times must increase. When the reader has been away too long the snapshot is dropped and counted. */
	void push(const VisualState& state) { ring.push(state); }
	/** Reader thread. Returns false until two snapshots exist. Beyond the newest snapshot the state is carried on for at most `maxAhead` seconds. */
	bool sample(Real time, VisualState& out, Real maxAhead = 0.02);
	/** Reader thread. Time of the newest snapshot received so far, -1 when there is none. */
	Real newestTime();
	unsigned dropped() const { return ring.dropped(); }

	/** Snapshot of a car. */
	static VisualState capture(Real time, const ChassisState& body, const Telemetry& car, const VehicleSpec& spec);

private:
	void drain();
	const VisualState& back(unsigned age) const { return kept[(count - 1 - age) % kKept]; }

	SnapshotQueue<VisualState, 64> ring; // on their way between the threads: half a second at 120 Hz
	std::array<VisualState, kKept> kept; // reader only
	unsigned count = 0;
};
} // namespace corniche
