// Engine sound from gas dynamics, no recording involved.
//
// Every cylinder is a volume of gas that the piston compresses, the fuel heats and the valves empty, at audio rate. What rushes out is a pressure wave in a pipe;
// loud waves travel faster than quiet ones, so their front steepens on the way, which is the rasp of an engine at work. The waves meet other cylinders in the
// collectors, lose strength in turbines, catalysts and silencers, partly bounce back at the open end, and the rest is what one hears, in pascals at one metre.
// The intake works the same way in the other direction. Idle, load, overrun, gear changes and burning fuel in the exhaust are not separate sounds: they are states of the gas.
#pragma once

#include "Corniche/PressureWave.h"
#include "Corniche/Sound.h"

namespace corniche
{
/** Shape of an engine as far as the gas is concerned. Lengths in metres, areas in m². The pipes are estimates from the layout of each car, not manufacturer data. */
struct EngineLayout
{
	static constexpr int kMaxCylinders = 12;
	int cylinders = 8;
	std::array<float, kMaxCylinders> firesAt{};     // share of the 720 degree cycle, in cylinder order
	std::array<int, kMaxCylinders> group{};         // collector the cylinder empties into: 0 and 1 belong to the first bank, 2 and 3 to the second
	float cylinderVolume = 5e-4f;    // m³ swept
	float compression = 10.0f;
	float exhaustOpens = 0.0f, exhaustShuts = 0.0f, intakeOpens = 0.0f, intakeShuts = 0.0f; // degrees after firing dead centre, under load
	float camExhaust = 0.0f, camIntake = 0.0f;      // degrees by which the camshafts pull the valves apart at idle
	float exhaustValve = 9e-4f, intakeValve = 1.2e-3f;                                      // effective area, wide open
	float primaryLength = 0.5f, primaryArea = 1.4e-3f;
	float groupLength = 0.4f, groupArea = 2.2e-3f;
	float bankLength = 0.8f, bankArea = 3.0e-3f;
	float crossLength = 0.2f, crossArea = 2e-3f;    // pipe that links the two banks
	float rearLength = 0.5f, rearArea = 3.5e-3f;
	float boxLength = 0.4f, boxArea = 1.6e-2f;      // silencer
	float tailLength = 0.3f, tailArea = 4.4e-3f;
	float boxLoss = 0.5f;            // share of the wave the silencer lets through on each pass
	float unevenness = 0.05f;        // difference in length between the two banks
	float exhaustLevel = 0.4f;       // what the parts left out of the model take away: resonators, perforated walls, bends
	bool turbo = false;
	float turbineResistance = 0.0f;
	float runnerLength = 0.3f, runnerArea = 1.6e-3f;
	float plenumVolume = 7e-3f;
	float ductLength = 0.7f, ductArea = 9e-3f;
	float idleVariation = 0.10f, loadVariation = 0.02f; // from one combustion to the next
	float limiterRpm = 7000.0f, idleRpm = 800.0f;
	float injectorTick = 0.0f, valveTick = 1.0f, gearWhine = 0.0f; // mechanical noise
	std::array<float, 3> blockModes{900.0f, 1700.0f, 2900.0f};
};

CORNICHECORE_API EngineLayout makeRS6Engine();
CORNICHECORE_API EngineLayout makeSVJEngine();

class CORNICHECORE_API EngineSound
{
public:
	enum Part : unsigned { Exhaust = 1, Intake = 2, Mechanical = 4, All = 7 };

	/** Not on the audio thread: fills tables. `parts`: what this voice computes; a voice for the rear of the car needs the exhaust only. */
	void setup(const EngineLayout& layout, float sampleRate, unsigned parts = All, unsigned seed = 1);
	/** Moves on to `target` along the block and adds nothing: the outputs are overwritten. Pressures in pascals at one metre. Any output may be null. */
	void render(const SoundInput& target, float* exhaust, float* intake, float* mechanical, int samples);

	/** Crank angle, share of the cycle: lets a test look at one cylinder. */
	float phase() const { return crank; }
	float cylinderPressure(int i) const { return cylinders[static_cast<std::size_t>(i)].pressure; } // atmospheres
	float plenumPressure() const { return plenum; }
	/** How many times fuel has burnt in the collectors so far, and how hard the last time, 0 to 1: what is heard as a crack is seen as a flame. */
	unsigned cracks() const { return crackCount; }
	float lastCrack() const { return crackStrength; }

private:
	static constexpr int kTable = 1024;

	struct PipeShape
	{
		float length = 0.5f, area = 1e-3f, coolness = 1.0f; // speed of sound as a share of the one at the valves
		float delay = 20.0f, impedance = 1e-3f, conductance = 1e3f;
		float damp = 0.8f, keep = 0.98f;
		float atEnd = 0.0f, atStart = 0.0f;                 // waves arriving at each end
		float softOut = 0.0f, softBack = 0.0f;
	};
	template<class Carrier> struct Pipe : PipeShape
	{
		Carrier out, back;
		void read(unsigned at)
		{
			softOut += (out.read(at, delay) - softOut) * damp + 1e-20f;
			softBack += (back.read(at, delay) - softBack) * damp + 1e-20f;
			atEnd = softOut * keep;
			atStart = softBack * keep;
		}
		void write(unsigned at, float fromStart, float fromEnd)
		{
			out.push(at, fromStart, delay);
			back.push(at, fromEnd, delay);
		}
	};
	using LoudPipe = Pipe<LoudWave>;
	using QuietPipe = Pipe<QuietWave>;

	struct Cylinder
	{
		float pressure = 1.0f, mass = 1.0f, temperature = 1.0f, volume = 1.0f;
		float strength = 1.0f, heat = 0.0f, build = 1.0f, last = 0.0f;
		bool exhaustOpen = false, intakeOpen = false;
	};

	void shape(PipeShape& pipe, float length, float area, float coolness, float hertz, float keep) const;
	void tune(PipeShape& pipe, float speed) const;
	void updateSpeeds();
	void step(float cycles);
	float table(const std::array<float, kTable + 1>& t, float phase) const
	{
		const float x = phase * static_cast<float>(kTable);
		const int i = static_cast<int>(x);
		const auto k = static_cast<std::size_t>(i);
		return t[k] + (t[k + 1] - t[k]) * (x - static_cast<float>(i));
	}

	EngineLayout spec;
	unsigned parts = All;
	float rate = 96000.0f, dt = 1.0f / 96000.0f, hostRate = 48000.0f;
	int oversampling = 2;
	std::array<float, kTable + 1> volumeTable{}, exhaustTable{}, intakeTable{};

	std::array<Cylinder, EngineLayout::kMaxCylinders> cylinders;
	std::array<LoudPipe, EngineLayout::kMaxCylinders> primary;
	std::array<QuietPipe, EngineLayout::kMaxCylinders> runner;
	std::array<LoudPipe, 4> groups;
	std::array<LoudPipe, 2> bank, rear, tail;
	std::array<QuietPipe, 2> box, bypass;
	QuietPipe cross, duct;
	std::array<float, 4> burst{}, burstFeed{}, breath{};
	unsigned crackCount = 0;
	float crackStrength = 0.0f;
	std::array<float, 2> mouth{}, mouthFlow{};
	std::array<Biquad, 2> tailColour;

	unsigned now = 0;
	float crank = 0.0f, rpm = 0.0f, filling = 0.0f, boost = 0.0f, burn = 1.0f, flaps = 1.0f, afterfire = 0.0f, starter = 0.0f, overlap = 0.0f;
	float gasTemperature = 2.4f, soundSpeed = 520.0f;
	float exhaustGain = 1.0f, intakeGain = 1.0f; // orifice strength of a wide-open valve against its pipe
	float plenum = 1.0f, plenumMean = 1.0f, demand = 0.0f, throttleGain = 0.05f, ductMouth = 0.0f, ductFlow = 0.0f;
	float overrun = 0.0f;            // seconds since the driver lifted at speed, for the fuel left in the pipes
	float exhaustSample = 0.0f, intakeSample = 0.0f, mechanicalSample = 0.0f;
	float exhaustPole = 0.0f, intakePole = 0.0f, mouthPole = 0.2f, radiationPole = 0.2f, ductMouthPole = 0.2f, ductRadiationPole = 0.2f;
	float knock = 0.0f, tick = 0.0f, tickPole = 0.3f, whine = 0.0f, starterPhase = 0.0f;
	std::array<Biquad, 3> block;
	std::array<Biquad, 9> decimate;  // three per output
	std::array<Biquad, 3> blockDc;
	Noise noise;
};
} // namespace corniche
