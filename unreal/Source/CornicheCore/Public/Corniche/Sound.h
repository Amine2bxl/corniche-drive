// What the sound voices share: the state they follow, how that state crosses from the physics thread to the audio thread, and a few filters.
// The audio thread asks for blocks at its own pace; physics snapshots arrive in bursts, once per rendered frame. `SoundFeed` turns those bursts into a steady flow,
// so that the pitch of an engine never steps or wobbles with the frame rate.
#pragma once

#include "Corniche/SnapshotQueue.h"
#include "Corniche/Vehicle.h"

namespace corniche
{
struct SoundWheel
{
	float slideSpeed = 0.0f;         // m/s between rubber and road
	float saturation = 0.0f;         // 1 = grip peak
	float load = 0.0f;               // N
	float rollingSpeed = 0.0f;       // m/s
	float brake = 0.0f;              // 0 to 1
	float roughness = 0.0f;          // of the surface, 0 smooth to 1 gravel
	float waterMm = 0.0f;
	float loose = 0.0f;              // 1 on gravel and grass
};

struct SoundInput
{
	Real time = 0.0;
	float engineRpm = 0.0f;
	float filling = 0.0f;            // share of the full cylinder filling
	float boost = 0.0f;              // 0 to 1
	float burn = 1.0f;               // 0 when the fuel is cut
	float throttle = 0.0f;
	float flaps = 1.0f;              // exhaust flaps, 0 shut to 1 open
	float afterfire = 0.0f;          // how readily unburnt fuel burns in the exhaust on the overrun, 0 to 1
	float starter = 0.0f;            // 1 while the starter turns the engine
	float outputRpm = 0.0f;          // gearbox output shaft
	float torque = 0.0f;             // at the gearbox output, as a share of its maximum, negative on the overrun
	float speed = 0.0f;              // m/s
	float airSpeed = 0.0f;           // m/s
	float splash = 0.0f;             // how hard the car beats into the sea, 0 to 1
	std::array<SoundWheel, kWheels> wheels{};

	CORNICHECORE_API static SoundInput capture(Real time, const Telemetry& car, const Controls& controls, const VehicleSpec& spec);
};

/** Linear blend of two states. */
CORNICHECORE_API SoundInput blend(const SoundInput& a, const SoundInput& b, float t);

class CORNICHECORE_API SoundFeed
{
public:
	/** Physics thread, once per tick. */
	void push(const SoundInput& input) { queue.push(input); }
	/** Audio thread. Moves the playing point by `seconds` and returns the state there. */
	const SoundInput& advance(Real seconds);
	/** Audio thread: delay between the newest snapshot and what is heard, seconds. */
	Real latency() const { return wantedLatency; }

private:
	static constexpr unsigned kKept = 32;
	const SoundInput& back(unsigned age) const { return kept[(count - 1 - age) % kKept]; }

	SnapshotQueue<SoundInput, 64> queue;
	std::array<SoundInput, kKept> kept{};
	unsigned count = 0;
	Real playing = 0.0, rate = 1.0, wantedLatency = 0.03;
	SoundInput now;
};

/** White noise, uniform between -1 and 1. */
struct Noise
{
	unsigned state = 0x9E3779B9u;
	float next()
	{
		state ^= state << 13;
		state ^= state >> 17;
		state ^= state << 5;
		return static_cast<float>(static_cast<int>(state)) * (1.0f / 2147483648.0f);
	}
	/** Close to a normal distribution, standard deviation 1. */
	float bell() { return (next() + next() + next() + next()) * 0.866f; }
};

/** Coefficient of a one-pole low-pass filter. */
inline float poleFor(float hertz, float rate) { return 1.0f - std::exp(-6.2831853f * std::min(hertz, 0.45f * rate) / rate); }

struct Biquad
{
	float b0 = 1.0f, b1 = 0.0f, b2 = 0.0f, a1 = 0.0f, a2 = 0.0f;
	float z1 = 0.0f, z2 = 0.0f;

	float run(float x)
	{
		const float y = b0 * x + z1;
		z1 = b1 * x - a1 * y + z2 + 1e-20f; // the constant keeps the state out of the slow denormal range
		z2 = b2 * x - a2 * y;
		return y;
	}
	void lowPass(float hertz, float q, float rate);
	void highPass(float hertz, float q, float rate);
	/** Unit gain at the centre. */
	void bandPass(float hertz, float q, float rate);
	void peak(float hertz, float q, float decibels, float rate);
	void highShelf(float hertz, float decibels, float rate);
};
} // namespace corniche
