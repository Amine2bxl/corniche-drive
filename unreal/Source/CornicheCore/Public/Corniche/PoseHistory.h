// Bridges the fixed physics rate and the changing render rate. Physics pushes one snapshot per tick; the renderer asks for the car at its own time and gets a
// smooth value in between, never a snapshot repeated or skipped. One writer thread, one reader thread, no lock: a ring that the reader empties each frame.
#pragma once

#include "Corniche/Vehicle.h"

#include <atomic>

namespace corniche
{
struct VisualWheel
{
	Real travel = 0.0, steer = 0.0, camber = 0.0, spin = 0.0, spinSpeed = 0.0, deflection = 0.0;
	Real slidePower = 0.0, slideSpeed = 0.0, load = 0.0, discTemperature = 60.0;
};

struct VisualState
{
	Real time = 0.0;
	Vec3 position{};
	Quat rotation{};
	std::array<VisualWheel, kWheels> wheels{};
	Real engineRpm = 0.0, engineLoad = 0.0, boost = 0.0, speed = 0.0;
	Vec3 acceleration{};
	Real steeringWheel = 0.0;        // rad at the driver's hands
};

class CORNICHECORE_API PoseHistory
{
public:
	/** Snapshots on their way between the threads: half a second at 120 Hz. */
	static constexpr unsigned kInFlight = 64;
	/** Snapshots kept by the reader. */
	static constexpr unsigned kKept = 16;

	/** Reader thread, while no physics is running. */
	void clear();
	/** Physics thread. Times must increase. When the reader has been away too long the snapshot is dropped and counted. */
	void push(const VisualState& state);
	/** Reader thread. Returns false until two snapshots exist. Beyond the newest snapshot the state is carried on for at most `maxAhead` seconds. */
	bool sample(Real time, VisualState& out, Real maxAhead = 0.02);
	/** Reader thread. Time of the newest snapshot received so far, -1 when there is none. */
	Real newestTime();
	unsigned dropped() const { return lost.load(std::memory_order_relaxed); }

	/** Snapshot of a car. */
	static VisualState capture(Real time, const ChassisState& body, const Telemetry& car, const VehicleSpec& spec);

private:
	void drain();
	const VisualState& back(unsigned age) const { return kept[(count - 1 - age) % kKept]; }

	std::array<VisualState, kInFlight> ring;
	std::atomic<unsigned> head{0};   // next slot to write, owned by the writer
	std::atomic<unsigned> tail{0};   // next slot to read, owned by the reader
	std::atomic<unsigned> lost{0};
	std::array<VisualState, kKept> kept; // reader only
	unsigned count = 0;
};
} // namespace corniche
