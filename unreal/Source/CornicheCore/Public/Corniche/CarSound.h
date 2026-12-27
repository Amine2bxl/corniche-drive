// The voices of a car: engine, tyres, wind, gears, turbochargers, brakes, and what of it reaches the cabin.
// The host places one voice per part of the car and asks each for blocks of samples on its audio thread. Nothing here allocates, locks or waits.
#pragma once

#include "Corniche/EngineSound.h"

#include <atomic>

namespace corniche
{
/** Where a voice sits. The four outer ones are mono sources to place in space. The cabin is stereo, goes straight to the ears, and replaces the others when the listener sits inside. */
enum class VoicePlace : int { Tail = 0, EngineBay, FrontAxle, RearAxle, Cabin };

/** How much of each source gets into the cabin: gain, and frequency above which the walls stop it. */
struct CabinSpec
{
	struct Path { float gain = 0.1f, hertz = 500.0f; };
	Path exhaust, intake, block, tyres, gears;
	float wind = 3e-5f;              // Pa per (m/s)²
	float thump = 0.1f;              // jolts of the driveline
};

/** One tyre: rolling noise, squeal, scrubbing, gravel, spray, brake pads. */
class CORNICHECORE_API TyreSound
{
public:
	void setup(float sampleRate, unsigned seed);
	/** Adds pascals at one metre. */
	void render(const SoundWheel& wheel, float* out, int samples);

private:
	struct Ramp { float now = 0.0f, step = 0.0f; void aim(float wanted, float perSample) { step = (wanted - now) * perSample; } float next() { now += step; return now; } };
	float rate = 48000.0f, dt = 1.0f / 48000.0f;
	Noise noise;
	Biquad hum, scrubbing, spray, pads, stoneLow, stoneHigh;
	Ramp humLevel, rumbleLevel, scrubLevel, sprayLevel, padLevel, stoneLevel, slide, drive;
	float rumblePole = 0.02f, rumble = 0.0f, rumble2 = 0.0f, wobble = 0.0f, drift = 0.0f, stone = 0.0f;
	std::array<float, 3> position{}, velocity{}, omega{};
};

/** The sea that a car beats into: a deep blow, then the water that falls back. */
class CORNICHECORE_API SplashSound
{
public:
	void setup(float sampleRate);
	/** Adds pascals at one metre. Costs nothing while the sea is calm. */
	void render(float strength, float* out, int samples);

private:
	float rate = 48000.0f, blow = 0.0f, fall = 0.0f, soft = 0.0f, softer = 0.0f, blowPole = 0.02f;
	Noise noise;
	Biquad hiss;
};

/** Travel from the car to the listener: the delay that makes the pitch rise and fall as a car goes by, the echo of the road surface, the loss with distance, and what air and obstacles take away. */
class CORNICHECORE_API SoundPath
{
public:
	void setup(float sampleRate);
	void render(float* samples, int count, float metres, float muffled);

private:
	static constexpr unsigned kLine = 16384;
	static constexpr unsigned kMask = kLine - 1;
	std::array<float, kLine> line{};
	unsigned at = 0;
	float rate = 48000.0f, distance = -1.0f, closing = 0.0f, air = 0.0f, echo = 0.0f, veil = 0.0f, spreading = 0.0f;
	float read(float delay) const;
};

class CORNICHECORE_API CarVoice
{
public:
	/** Not on the audio thread. */
	void setup(VoicePlace place, const EngineLayout& engine, const CabinSpec& cabin, float sampleRate);
	int channels() const { return place == VoicePlace::Cabin ? 2 : 1; }

	/** Physics thread, once per tick. */
	void push(const SoundInput& input) { feed.push(input); }
	/** Any thread. `muffled`: 0 in plain view, 1 behind a wall. */
	void setListener(float metres, float muffled) { listenerMetres.store(metres, std::memory_order_relaxed); listenerMuffled.store(muffled, std::memory_order_relaxed); }

	/** Any thread. 0 to 1, reached smoothly. A silent voice costs nothing: the host turns off the cabin seen from outside, and the outside seen from the cabin. */
	void setVolume(float share) { wantedVolume.store(share, std::memory_order_relaxed); }

	/** Audio thread: interleaved samples between -1 and 1. The loss with distance is included, the host only places the sound left and right. */
	void render(float* out, int frames);

	/** Any thread: how many cracks of the exhaust this voice has played so far, and how strong the last one was, 0 to 1. Only the voices that carry the exhaust have any. */
	unsigned cracks() const { return crackCount.load(std::memory_order_acquire); }
	float lastCrack() const { return crackStrength.load(std::memory_order_relaxed); }

	/** Of the last block, pascals at one metre, or at the ears in the cabin. */
	float pressure() const { return loudness; }

private:
	static constexpr int kBlock = 64;
	void renderBlock(const SoundInput& input, float* left, float* right, int frames);
	void drivelineBlock(const SoundInput& input, float* gears, float* thumps, int frames);

	VoicePlace place = VoicePlace::Tail;
	EngineLayout layout;
	CabinSpec walls;
	float rate = 48000.0f;
	SoundFeed feed;
	EngineSound engine;
	std::array<TyreSound, kWheels> tyres;
	SplashSound sea;
	SoundPath path;
	Noise noise;
	std::atomic<float> listenerMetres{5.0f}, listenerMuffled{0.0f}, wantedVolume{1.0f};
	std::atomic<unsigned> crackCount{0};
	std::atomic<float> crackStrength{0.0f};
	float volume = 0.0f;

	std::array<Biquad, 5> wall, wallSteep; // exhaust, intake, block, tyres, gears
	std::array<Biquad, 2> windColour;
	std::array<float, 2> windSoft{}, windSofter{};
	float gust = 0.0f, windLevel = 0.0f;
	Biquad hiss, vent, thumpLow, thumpHigh;
	float whine = 0.0f, whineLevel = 0.0f, whistle = 0.0f, whistleLevel = 0.0f, ventLevel = 0.0f, lastBoost = 0.0f, lastTorque = 0.0f, thumpFeed = 0.0f;
	float spread = 0.0f, loudness = 0.0f, measured = 0.0f, gain = 0.0f, gate = 0.0f;
};

CORNICHECORE_API CabinSpec makeRS6Cabin();
CORNICHECORE_API CabinSpec makeSVJCabin();
} // namespace corniche
