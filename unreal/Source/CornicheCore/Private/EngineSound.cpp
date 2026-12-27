#include "Corniche/EngineSound.h"

#include <initializer_list>
#include <memory>

namespace corniche
{
namespace
{
// Units inside this file: pressure in atmospheres, temperature in units of 300 K, volume in swept volumes of one cylinder, mass so that pressure x volume = mass x temperature.
constexpr float kGasHeat = 86100.0f; // R T at 300 K, J/kg
constexpr float kGamma = 1.34f, kFlow = 0.676f, kCritical = 0.54f; // choked flow function and pressure ratio
constexpr float kDegrees = 1.0f / 720.0f;

inline float wrapped(float phase) { return phase >= 1.0f ? phase - 1.0f : (phase < 0.0f ? phase + 1.0f : phase); }

/**
 * Gas through a valve, solved together with the pressure step it causes in the pipe behind. `rest`: pressure in the pipe if nothing flowed. `strength`: size of the
 * opening against the pipe. Returns the pressure step in the pipe, positive when gas leaves the cylinder. The curve of compressible flow is taken as an ellipse, which
 * is within 2 % of the exact one and has a solution in closed form.
 */
inline float valveFlow(float inside, float insideTemperature, float rest, float pipeTemperature, float strength)
{
	if (inside > rest)
	{
		const float k = strength * inside * kFlow / std::sqrt(insideTemperature);
		const float c = inside * kCritical - rest;
		if (k <= c) return k; // faster than sound in the valve: the pipe has no say
		const float b = inside * (1.0f - kCritical), n = b * b + k * k;
		const float z = (k * std::sqrt(std::max(0.0f, n - c * c)) - b * c) / n;
		return std::max(0.0f, inside * kCritical + b * z - rest);
	}
	const float k = 2.0f * strength * strength * rest / pipeTemperature;
	const float step = 0.5f * (std::sqrt(k * k + 4.0f * k * (rest - inside)) - k);
	return -std::min(step, strength * rest * kFlow / std::sqrt(pipeTemperature));
}

/** Opening of a valve, 0 to 1, from a fast cam. */
float lift(float degrees, float opens, float shuts)
{
	const float x = (degrees - opens) / (shuts - opens);
	if (x <= 0.0f || x >= 1.0f) return 0.0f;
	const float a = 4.0f * x * (1.0f - x);
	return std::min(1.0f, 1.12f * a * a * (1.6f - 0.6f * a));
}
} // namespace

EngineLayout makeRS6Engine()
{
	EngineLayout e;
	e.cylinders = 8;
	// 1-3-7-2-6-5-4-8, a combustion every 90 degrees, but 90, 180, 270 and 180 degrees apart within a bank: the burble of a cross-plane V8.
	constexpr std::array<int, 8> order{1, 3, 7, 2, 6, 5, 4, 8};
	for (std::size_t i = 0; i < order.size(); ++i) e.firesAt[static_cast<std::size_t>(order[i] - 1)] = static_cast<float>(i) / 8.0f;
	e.group = {0, 1, 1, 0, 2, 3, 3, 2, 0, 0, 0, 0};
	e.cylinderVolume = 3.996e-3f / 8.0f;
	e.compression = 10.1f;
	e.exhaustOpens = 146.0f; e.exhaustShuts = 374.0f; e.intakeOpens = 346.0f; e.intakeShuts = 572.0f; e.camExhaust = 10.0f; e.camIntake = 22.0f;
	e.exhaustValve = 6.6e-4f; e.intakeValve = 9.0e-4f;
	e.primaryLength = 0.26f; e.primaryArea = 9.6e-4f;
	e.groupLength = 0.14f; e.groupArea = 1.1e-3f;
	e.bankLength = 1.25f; e.bankArea = 3.3e-3f;
	e.crossLength = 0.18f; e.crossArea = 2.6e-3f;
	e.rearLength = 1.75f; e.rearArea = 3.3e-3f;
	e.boxLength = 0.46f; e.boxArea = 2.2e-2f; e.boxLoss = 0.42f;
	e.tailLength = 0.42f; e.tailArea = 4.8e-3f;
	e.unevenness = 0.09f;
	e.exhaustLevel = 0.40f;
	e.turbo = true;
	e.turbineResistance = 6.5e-6f;
	e.runnerLength = 0.22f; e.runnerArea = 1.5e-3f; e.plenumVolume = 6.0e-3f;
	e.ductLength = 0.55f; e.ductArea = 5.0e-3f;
	e.idleVariation = 0.13f; e.loadVariation = 0.030f;
	e.limiterRpm = 6800.0f; e.idleRpm = 650.0f;
	e.injectorTick = 1.0f; e.valveTick = 0.7f; e.gearWhine = 0.5f;
	e.blockModes = {820.0f, 1550.0f, 2700.0f};
	return e;
}

EngineLayout makeSVJEngine()
{
	EngineLayout e;
	e.cylinders = 12;
	// 1-12-4-9-2-11-6-7-3-10-5-8: a combustion every 60 degrees, one bank after the other. Each bank sounds like a straight six.
	constexpr std::array<int, 12> order{1, 12, 4, 9, 2, 11, 6, 7, 3, 10, 5, 8};
	for (std::size_t i = 0; i < order.size(); ++i) e.firesAt[static_cast<std::size_t>(order[i] - 1)] = static_cast<float>(i) / 12.0f;
	e.group = {0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3};
	e.cylinderVolume = 6.498e-3f / 12.0f;
	e.compression = 11.8f;
	e.exhaustOpens = 122.0f; e.exhaustShuts = 384.0f; e.intakeOpens = 338.0f; e.intakeShuts = 602.0f; e.camExhaust = 14.0f; e.camIntake = 32.0f;
	e.exhaustValve = 8.8e-4f; e.intakeValve = 1.25e-3f;
	e.primaryLength = 0.52f; e.primaryArea = 1.32e-3f;
	e.groupLength = 0.42f; e.groupArea = 2.1e-3f;
	e.bankLength = 0.55f; e.bankArea = 3.1e-3f;
	e.crossLength = 0.16f; e.crossArea = 1.7e-3f;
	e.rearLength = 0.34f; e.rearArea = 3.3e-3f;
	e.boxLength = 0.38f; e.boxArea = 1.5e-2f; e.boxLoss = 0.55f;
	e.tailLength = 0.26f; e.tailArea = 4.2e-3f;
	e.unevenness = 0.10f;
	e.exhaustLevel = 0.35f;
	e.runnerLength = 0.30f; e.runnerArea = 1.9e-3f; e.plenumVolume = 8.5e-3f;
	e.ductLength = 0.62f; e.ductArea = 1.5e-2f;
	e.idleVariation = 0.09f; e.loadVariation = 0.018f;
	e.limiterRpm = 8700.0f; e.idleRpm = 900.0f;
	e.injectorTick = 0.15f; e.valveTick = 1.3f; e.gearWhine = 1.0f;
	e.blockModes = {980.0f, 1900.0f, 3300.0f};
	return e;
}

void EngineSound::shape(PipeShape& pipe, float length, float area, float coolness, float hertz, float keep) const
{
	pipe.length = length;
	pipe.area = area;
	pipe.coolness = coolness;
	pipe.damp = poleFor(hertz, rate);
	pipe.keep = keep;
}

void EngineSound::tune(PipeShape& pipe, float speed) const
{
	pipe.delay = std::min(pipe.length / (speed * pipe.coolness) * rate, 330.0f);
	pipe.impedance = speed * pipe.coolness * spec.cylinderVolume / (pipe.area * kGasHeat);
	pipe.conductance = 1.0f / pipe.impedance;
}

void EngineSound::setup(const EngineLayout& layout, float sampleRate, unsigned wantedParts, unsigned seed)
{
	// Starts afresh in place: half a megabyte does not belong on the stack of whichever thread calls.
	std::destroy_at(this);
	std::construct_at(this);
	spec = layout;
	parts = wantedParts;
	hostRate = sampleRate;
	oversampling = sampleRate < 60000.0f ? 2 : 1;
	rate = sampleRate * static_cast<float>(oversampling);
	dt = 1.0f / rate;
	noise.state = 0x9E3779B9u * (seed * 2u + 1u);

	// Volume and valves over one cycle, from firing dead centre.
	const float dead = 1.0f / (spec.compression - 1.0f);
	for (int i = 0; i <= kTable; ++i)
	{
		const float degrees = 720.0f * static_cast<float>(i) / static_cast<float>(kTable), a = degrees * 0.017453293f;
		const auto k = static_cast<std::size_t>(i);
		volumeTable[k] = dead + 0.5f * (1.0f - std::cos(a)) + 0.035f * (1.0f - std::cos(2.0f * a));
		exhaustTable[k] = lift(degrees, spec.exhaustOpens, spec.exhaustShuts);
		intakeTable[k] = lift(degrees, spec.intakeOpens, spec.intakeShuts);
	}
	for (int i = 0; i < spec.cylinders; ++i)
	{
		const auto c = static_cast<std::size_t>(i);
		// No two castings are the same: a few per cent between cylinders, always the same for this engine.
		const float own = std::sin(static_cast<float>(i) * 2.4f + 0.7f);
		cylinders[c].build = 1.0f + 0.028f * own;
		shape(primary[c], spec.primaryLength * (1.0f + 0.030f * std::sin(static_cast<float>(i) * 1.7f)), spec.primaryArea, 1.0f, 15000.0f, 0.985f);
		shape(runner[c], spec.runnerLength, spec.runnerArea, 1.0f, 7000.0f, 0.985f);
	}
	for (std::size_t g = 0; g < groups.size(); ++g) shape(groups[g], spec.groupLength * (g % 2 ? 1.035f : 0.97f), spec.groupArea, 0.97f, 14000.0f, 0.975f);
	for (std::size_t b = 0; b < 2; ++b)
	{
		const float side = b ? 1.0f + 0.5f * spec.unevenness : 1.0f - 0.5f * spec.unevenness;
		// The catalyst sits at the end of this pipe: it takes the edge off the wave.
		shape(bank[b], spec.bankLength * side, spec.bankArea, 0.90f, spec.turbo ? 3600.0f : 6500.0f, spec.turbo ? 0.80f : 0.90f);
		shape(rear[b], spec.rearLength * side, spec.rearArea, 0.80f, 12000.0f, 0.96f);
		shape(box[b], spec.boxLength * (b ? 1.05f : 0.95f), spec.boxArea, 0.74f, 1100.0f, spec.boxLoss);
		shape(bypass[b], spec.boxLength * side, spec.rearArea, 0.74f, 9000.0f, 0.95f);
		shape(tail[b], spec.tailLength * side, spec.tailArea, 0.70f, 14000.0f, 0.98f);
		tailColour[b].bandPass(1500.0f, 0.45f, rate);
	}
	shape(cross, spec.crossLength, spec.crossArea, 0.82f, 5200.0f, 0.96f);
	shape(duct, spec.ductLength, spec.ductArea, 1.0f, 6000.0f, 0.97f);

	for (std::size_t m = 0; m < block.size(); ++m) block[m].bandPass(spec.blockModes[m], 5.0f, rate);
	for (Biquad& b : blockDc) b.highPass(14.0f, 0.7071f, hostRate);
	constexpr std::array<float, 3> kQ{0.5176f, 0.7071f, 1.9319f}; // sixth order Butterworth
	for (std::size_t i = 0; i < decimate.size(); ++i) decimate[i].lowPass(0.42f * hostRate, kQ[i % 3], rate);
	tickPole = poleFor(5200.0f, rate);
	rpm = 0.0f;
	updateSpeeds();
	const auto clear = [](LoudPipe& pipe) {
		pipe.out.clear(pipe.delay);
		pipe.back.clear(pipe.delay);
	};
	for (LoudPipe& p : primary) clear(p);
	for (LoudPipe& p : groups) clear(p);
	for (std::size_t b = 0; b < 2; ++b)
		for (LoudPipe* p : {&bank[b], &rear[b], &tail[b]}) clear(*p);
}

void EngineSound::updateSpeeds()
{
	soundSpeed = 338.4f * std::sqrt(gasTemperature);
	for (PipeShape& p : primary) tune(p, soundSpeed);
	for (PipeShape& p : groups) tune(p, soundSpeed);
	for (std::size_t b = 0; b < 2; ++b)
	{
		bypass[b].area = spec.rearArea * std::max(0.02f, flaps);
		for (PipeShape* p : std::initializer_list<PipeShape*>{&bank[b], &rear[b], &box[b], &bypass[b], &tail[b]}) tune(*p, soundSpeed);
	}
	tune(cross, soundSpeed);
	constexpr float kAirSpeed = 358.0f;
	for (PipeShape& p : runner) tune(p, kAirSpeed);
	tune(duct, kAirSpeed);
	const float flow = std::sqrt(kGasHeat);
	exhaustGain = soundSpeed * spec.exhaustValve * flow / (spec.primaryArea * kGasHeat);
	intakeGain = kAirSpeed * spec.intakeValve * flow / (spec.runnerArea * kGasHeat);
	// Open end: long waves come back upside down, short ones leave.
	const float radius = std::sqrt(spec.tailArea / 3.14159f), ductRadius = std::sqrt(spec.ductArea / 3.14159f);
	mouthPole = poleFor(0.55f * soundSpeed * 0.7f / (6.2832f * radius), rate);
	radiationPole = poleFor(9000.0f, rate); // seen from behind: an open pipe beams its high notes along its axis
	ductMouthPole = poleFor(0.55f * kAirSpeed / (6.2832f * ductRadius), rate);
	ductRadiationPole = poleFor(1.6f * 340.0f / (6.2832f * ductRadius), rate);
}

void EngineSound::step(float cycles)
{
	crank = wrapped(crank + cycles);
	const float speedShare = rpm / spec.limiterRpm;
	const bool wantExhaust = (parts & Exhaust) != 0, wantIntake = (parts & Intake) != 0, wantMechanical = (parts & Mechanical) != 0;
	const auto count = static_cast<std::size_t>(spec.cylinders);

	// 1. What arrives at both ends of every pipe.
	if (wantExhaust)
	{
		for (std::size_t i = 0; i < count; ++i) primary[i].read(now);
		for (LoudPipe& p : groups) p.read(now);
		for (std::size_t b = 0; b < 2; ++b)
		{
			bank[b].read(now);
			rear[b].read(now);
			box[b].read(now);
			bypass[b].read(now);
			tail[b].read(now);
		}
		cross.read(now);
	}
	if (wantIntake)
	{
		for (std::size_t i = 0; i < count; ++i) runner[i].read(now);
		duct.read(now);
	}

	// 2. Cylinders.
	constexpr float kJetNoise = 3.0f;
	constexpr float kSpark = -14.0f * kDegrees, kBurnLength = 64.0f * kDegrees;
	const float variation = spec.idleVariation + (spec.loadVariation - spec.idleVariation) * std::min(1.0f, std::max(0.0f, (filling - 0.12f) / 0.4f));
	const float exhaustShift = (1.0f - overlap) * spec.camExhaust * kDegrees, intakeShift = (1.0f - overlap) * spec.camIntake * kDegrees;
	std::array<float, 4> arriving{};
	float drawn = 0.0f, pressing = 0.0f;
	for (std::size_t i = 0; i < count; ++i)
	{
		Cylinder& c = cylinders[i];
		const float phase = wrapped(crank - spec.firesAt[i]);
		const float volume = table(volumeTable, phase);
		// Compression without heat exchange, second order.
		const float e = c.volume / volume - 1.0f;
		c.pressure *= 1.0f + kGamma * e * (1.0f + 0.5f * (kGamma - 1.0f) * e);
		c.volume = volume;

		// Combustion: the share of fuel burnt follows a Wiebe curve.
		const float since = wrapped(phase - kSpark);
		if (since < kBurnLength)
		{
			if (since < c.last) // spark
			{
				c.strength = burn * c.build * std::max(0.0f, 1.0f + variation * noise.bell());
				c.heat = 24.0f * c.mass * c.strength;
				if (starter > 0.0f && burn > 0.0f && noise.next() < -0.2f) c.heat *= 0.2f; // the first combustions are ragged
			}
			const float x = since / kBurnLength;
			c.pressure += (kGamma - 1.0f) * c.heat * 15.0f * x * x * std::exp(-5.0f * x * x * x) * cycles / kBurnLength / volume;
		}
		c.last = since;
		// Rings let a little through: an engine left alone comes back to the pressure of the air.
		c.pressure += (1.0f - c.pressure) * 1.5f * dt;
		c.temperature = std::max(0.5f, c.pressure * volume / std::max(0.02f, c.mass));

		const float exhaustLift = table(exhaustTable, wrapped(phase + exhaustShift)), intakeLift = table(intakeTable, wrapped(phase - intakeShift));
		if (exhaustLift > 0.0f)
		{
			LoudPipe& p = primary[i];
			const float rest = wantExhaust ? std::max(0.05f, 1.0f + 2.0f * p.atStart) : 1.0f + (spec.turbo ? 1.1f * boost : 0.1f * speedShare);
			float w = valveFlow(c.pressure, c.temperature, rest, gasTemperature, exhaustGain * exhaustLift);
			w *= 1.0f + std::min(0.3f, kJetNoise * std::abs(w)) * noise.next(); // the jet behind the valve is turbulent, the more so the faster it is
			const float moved = w * p.conductance * dt;
			c.pressure = std::max(0.03f, c.pressure - kGamma * (w > 0.0f ? c.temperature : gasTemperature) * moved / volume);
			c.mass = std::max(0.02f, c.mass - moved);
			if (wantExhaust) p.out.push(now, p.atStart + w, p.delay);
			c.exhaustOpen = true;
		}
		else
		{
			if (wantExhaust) primary[i].out.push(now, 0.985f * primary[i].atStart, primary[i].delay);
			if (c.exhaustOpen) { c.exhaustOpen = false; tick += spec.valveTick * (0.10f + speedShare * speedShare) * (0.7f + 0.3f * noise.next()); }
		}
		if (intakeLift > 0.0f)
		{
			QuietPipe& p = runner[i];
			// The waves of the intake are counted from the mean pressure of the plenum, so that friction in the runners does not leak air.
			const float rest = wantIntake ? std::max(0.05f, plenumMean + 2.0f * p.atEnd) : plenumMean;
			const float w = valveFlow(c.pressure, c.temperature, rest, 1.1f, intakeGain * intakeLift);
			const float moved = w * p.conductance * dt;
			c.pressure = std::max(0.03f, c.pressure - kGamma * (w > 0.0f ? c.temperature : 1.1f) * moved / volume);
			c.mass = std::max(0.02f, c.mass - moved);
			if (wantIntake) p.back.push(now, p.atEnd + w, p.delay);
			c.intakeOpen = true;
		}
		else
		{
			if (wantIntake) runner[i].back.push(now, 0.985f * runner[i].atEnd, runner[i].delay);
			if (c.intakeOpen) { c.intakeOpen = false; tick += (0.8f * spec.valveTick * (0.10f + speedShare * speedShare) + 0.35f * spec.injectorTick) * (0.7f + 0.3f * noise.next()); }
		}
		if (wantExhaust) arriving[static_cast<std::size_t>(spec.group[i])] += primary[i].conductance * primary[i].atEnd;
		if (wantMechanical) pressing += c.pressure * (1.0f + 0.4f * std::sin(static_cast<float>(i) * 2.1f));
	}

	// 3. Exhaust: collectors, turbines, the pipe that links the banks, silencers, tail pipes.
	if (wantExhaust)
	{
		std::array<float, 4> out{};
		std::array<float, 2> sum{}, weight{};
		std::array<int, 4> members{};
		for (std::size_t i = 0; i < count; ++i) ++members[static_cast<std::size_t>(spec.group[i])];
		const float primaryWeight = primary[0].conductance;
		for (std::size_t g = 0; g < groups.size(); ++g)
		{
			LoudPipe& p = groups[g];
			// Fuel that burns in the pipe: a push of a few milliseconds, never a clean one.
			burst[g] += (burstFeed[g] - burst[g]) * 0.10f;
			burstFeed[g] *= 1.0f - 420.0f * dt;
			const float push = burst[g] * (1.0f + 0.5f * noise.next());
			const float joint = 2.0f * (arriving[g] + p.conductance * p.atStart) / (static_cast<float>(members[g]) * primaryWeight + p.conductance) + push;
			const float flow = joint - 2.0f * p.atStart;
			// Gas that tears itself apart where three streams meet: noise that follows the pulses.
			breath[g] += (noise.next() - breath[g]) * 0.45f;
			out[g] = joint - p.atStart + 0.16f * breath[g] * flow * std::abs(flow);
			arriving[g] = joint;
			const std::size_t b = g / 2;
			sum[b] += p.conductance * p.atEnd;
			weight[b] += p.conductance;
		}
		for (std::size_t i = 0; i < count; ++i) primary[i].back.push(now, arriving[static_cast<std::size_t>(spec.group[i])] - primary[i].atEnd, primary[i].delay);

		exhaustSample = 0.0f;
		std::array<float, 2> joint{};
		for (std::size_t b = 0; b < 2; ++b)
		{
			// Bank: the collectors meet, in front of the turbine if there is one.
			const float open = 2.0f * sum[b] / weight[b], difference = open - 2.0f * bank[b].atStart;
			const float series = 1.0f / weight[b] + bank[b].impedance;
			const float r = spec.turbineResistance;
			const float flow = r > 0.0f ? std::copysign((std::sqrt(series * series + 4.0f * r * std::abs(difference)) - series) / (2.0f * r), difference) : difference / series;
			const float before = open - flow / weight[b];
			for (std::size_t g = 2 * b; g < 2 * b + 2; ++g) groups[g].write(now, out[g], before - groups[g].atEnd);

			// The two banks talk to each other.
			const float acrossIn = b ? cross.atEnd : cross.atStart;
			joint[b] = 2.0f * (bank[b].conductance * bank[b].atEnd + rear[b].conductance * rear[b].atStart + cross.conductance * acrossIn) / (bank[b].conductance + rear[b].conductance + cross.conductance);
			bank[b].write(now, bank[b].atStart + flow * bank[b].impedance, joint[b] - bank[b].atEnd);

			// Silencer: a wide chamber lined with wool, and a straight pipe that the flaps open.
			const float yr = rear[b].conductance, yb = box[b].conductance, yv = bypass[b].conductance, yt = tail[b].conductance;
			const float in = 2.0f * (yr * rear[b].atEnd + yb * box[b].atStart + yv * bypass[b].atStart) / (yr + yb + yv);
			const float leaving = 2.0f * (yt * tail[b].atStart + yb * box[b].atEnd + yv * bypass[b].atEnd) / (yt + yb + yv);
			rear[b].write(now, joint[b] - rear[b].atStart, in - rear[b].atEnd);
			box[b].write(now, in - box[b].atStart, leaving - box[b].atEnd);
			bypass[b].write(now, in - bypass[b].atStart, leaving - bypass[b].atEnd);

			// Open end. The gas moved per second radiates by its change: 2 x 1.2 / (4 pi) x dU/dt at one metre over the ground.
			const float arrives = tail[b].atEnd;
			mouth[b] += (arrives - mouth[b]) * mouthPole;
			const float returns = -0.96f * mouth[b];
			tail[b].write(now, leaving - tail[b].atStart, returns);
			const float velocity = (arrives - returns) * soundSpeed * tail[b].coolness / 1.33f;
			const float volumeFlow = velocity * spec.tailArea;
			const float hiss = tailColour[b].run(noise.next());
			exhaustSample += (0.191f * (volumeFlow - mouthFlow[b]) * rate + 1.2e-3f * hiss * velocity * velocity) * (b ? 0.80f : 1.0f); // one pipe is always nearer than the other
			mouthFlow[b] = volumeFlow;
		}
		cross.write(now, joint[0] - cross.atStart, joint[1] - cross.atEnd);
		exhaustPole += (spec.exhaustLevel * exhaustSample - exhaustPole) * radiationPole + 1e-20f;
		exhaustSample = exhaustPole;
	}

	// 4. Intake: runners, plenum, throttle, duct to the open air.
	if (wantIntake)
	{
		const float half = 0.5f * (plenum - plenumMean);
		for (std::size_t i = 0; i < count; ++i)
		{
			QuietPipe& p = runner[i];
			const float into = half - 0.94f * (p.atStart - half);
			p.out.push(now, into, p.delay);
			drawn += (into - p.atStart) * p.conductance;
		}
		demand += (drawn - demand) * 25.0f * dt;
		const float upstream = spec.turbo ? 1.0f + 1.25f * boost : 1.0f;
		const float full = spec.turbo ? 2.2f : 1.0f;
		const float target = std::min(0.22f + (full - 0.22f) * filling, upstream - 0.015f);
		const float space = spec.plenumVolume / spec.cylinderVolume;
		// The throttle opens by what the engine draws, plus what is missing in the plenum.
		const float wantedFlow = demand + (target - plenumMean) * space * 45.0f;
		const float ratio = std::min(std::max((plenumMean / upstream - kCritical) / (1.0f - kCritical), 0.0f), 0.995f);
		const float perGain = duct.conductance * upstream * kFlow * std::sqrt(1.0f - ratio * ratio);
		const float wantedGain = std::min(std::max(wantedFlow / perGain, 1e-4f), 1.15f);
		throttleGain += (wantedGain - throttleGain) * 180.0f * dt;
		const float rest = std::max(0.1f, 1.0f + 2.0f * duct.atEnd);
		const float w = valveFlow(plenum, 1.1f, rest, 1.0f, throttleGain);
		// Air that squeezes past a throttle hardly open hisses.
		const float squeeze = std::max(0.0f, rest - plenum) * std::max(0.0f, -w);
		plenum = std::max(0.05f, plenum + 1.54f / space * (-w * duct.conductance - drawn) * dt);
		plenumMean += (plenum - plenumMean) * 60.0f * dt;
		const float outside = 0.5f * (upstream - 1.0f), arrives = duct.atStart - outside;
		ductMouth += (arrives - ductMouth) * ductMouthPole;
		const float returns = -(spec.turbo ? 0.55f : 0.95f) * ductMouth;
		duct.write(now, outside + returns, duct.atEnd + w + 0.05f * squeeze * noise.next());
		const float volumeFlow = (arrives - returns) * 358.0f / 1.4f * spec.ductArea;
		// Behind a compressor, an intercooler and a filter housing, little is left of the pulses.
		const float raw = (spec.turbo ? 0.05f : 0.60f) * 0.191f * (volumeFlow - ductFlow) * rate;
		ductFlow = volumeFlow;
		intakePole += (raw - intakePole) * ductRadiationPole + 1e-20f;
		intakeSample = intakePole;
	}

	// 5. Block, valves, chain, starter.
	if (wantMechanical)
	{
		const float shock = (pressing - knock) * rate * 1e-3f;
		knock = pressing;
		tick -= tick * tickPole;
		whine += 23.0f * rpm / 60.0f * dt;
		if (whine > 1.0f) whine -= 1.0f;
		const float hit = 0.0045f * shock + 1.4f * tick;
		float body = 0.10f * hit;
		for (std::size_t m = 0; m < block.size(); ++m) body += block[m].run(hit) * (m == 1 ? 0.9f : 0.6f);
		body += 0.05f * spec.gearWhine * speedShare * std::sin(6.2831853f * whine);
		if (starter > 0.0f)
		{
			// The starter pinion turns about fourteen times faster than the crankshaft and labours at every compression.
			starterPhase = wrapped(starterPhase + 14.0f * 9.0f * std::max(rpm, 60.0f) / 60.0f * dt);
			const float s = 2.0f * starterPhase - 1.0f;
			body += starter * (0.30f * (s - s * s * s) + 0.05f * noise.next());
		}
		mechanicalSample = 18.0f * body;
	}
	++now;
}

void EngineSound::render(const SoundInput& target, float* exhaust, float* intake, float* mechanical, int samples)
{
	if (samples <= 0) return;
	const float steps = static_cast<float>(samples * oversampling), blockSeconds = steps * dt;
	const float startRpm = rpm, endRpm = std::max(0.0f, target.engineRpm);
	const auto follow = [&](float& value, float wanted, float seconds) { value += (wanted - value) * (1.0f - std::exp(-blockSeconds / seconds)); };
	follow(filling, target.filling, 0.006f);
	follow(boost, target.boost, 0.03f);
	follow(burn, target.burn, 0.002f);
	follow(flaps, target.flaps, 0.12f);
	follow(starter, target.starter, 0.01f);
	// The camshafts turn on their drive: hardly any overlap between the valves at idle, all of it under load.
	follow(overlap, std::min(1.0f, std::max(0.0f, (target.filling * std::max(burn, 0.3f) - 0.12f) / 0.35f)), 0.12f);
	afterfire = target.afterfire;
	if (burn < 0.02f) burn = 0.0f;
	const float work = std::max(0.0f, filling * burn), speedShare = rpm / spec.limiterRpm;
	follow(gasTemperature, 1.75f + 1.0f * std::sqrt(work) + 1.0f * work * speedShare, 0.45f);
	if ((parts & Intake) == 0) follow(plenumMean, 0.22f + ((spec.turbo ? 2.2f : 1.0f) - 0.22f) * filling, 0.02f);
	updateSpeeds();

	// On the overrun of a hot engine the last fuel burns in the collectors: cracks at random, denser just after the driver has lifted.
	overrun = burn <= 0.0f && target.throttle < 0.05f && rpm > 2.6f * spec.idleRpm ? overrun + blockSeconds : 0.0f;
	if (overrun > 0.03f && afterfire > 0.0f && (parts & Exhaust) != 0)
	{
		const float perSecond = afterfire * 26.0f * std::exp(-overrun / 0.9f) * std::min(1.0f, 1.6f * speedShare);
		if (0.5f + 0.5f * noise.next() < perSecond * blockSeconds)
		{
			const auto g = static_cast<std::size_t>(std::min(3.0f, 2.0f + 2.0f * noise.next()));
			const float strength = (0.25f + 0.75f * std::abs(noise.next())) * (0.5f + 0.7f * speedShare);
			burstFeed[g] = std::min(1.4f, burstFeed[g] + strength);
			crackStrength = std::min(1.0f, strength);
			++crackCount;
		}
	}

	for (int i = 0; i < samples; ++i)
	{
		float a = 0.0f, b = 0.0f, c = 0.0f;
		for (int k = 0; k < oversampling; ++k)
		{
			rpm = startRpm + (endRpm - startRpm) * static_cast<float>(i * oversampling + k + 1) / steps;
			step(rpm / 120.0f * dt);
			a = exhaustSample;
			b = intakeSample;
			c = mechanicalSample;
			if (oversampling > 1)
				for (std::size_t f = 0; f < 3; ++f)
				{
					if (exhaust) a = decimate[f].run(a);
					if (intake) b = decimate[f + 3].run(b);
					if (mechanical) c = decimate[f + 6].run(c);
				}
		}
		if (exhaust) exhaust[i] = blockDc[0].run(a);
		if (intake) intake[i] = blockDc[1].run(b);
		if (mechanical) mechanical[i] = blockDc[2].run(c);
	}
}
} // namespace corniche
