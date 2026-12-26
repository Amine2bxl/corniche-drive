// Checks of the sound of the engines: the physics of loud waves, the notes each engine must play, its noise, its stability.
#include "Check.h"

#include "Corniche/EngineSound.h"

#include <memory>
#include <string>

using namespace corniche;

namespace
{
constexpr float kRate = 48000.0f;

/** Level of one frequency in a signal, amplitude, Hann window. */
double level(const std::vector<float>& x, double hertz)
{
	double a = 0.0, b = 0.0;
	const double n = static_cast<double>(x.size());
	for (std::size_t i = 0; i < x.size(); ++i)
	{
		const double t = static_cast<double>(i), w = (1.0 - std::cos(kTwoPi * t / n)) * x[i], p = kTwoPi * hertz * t / kRate;
		a += w * std::cos(p);
		b += w * std::sin(p);
	}
	return 2.0 * std::sqrt(a * a + b * b) / n;
}

double rms(const std::vector<float>& x)
{
	double sum = 0.0;
	for (float v : x) sum += static_cast<double>(v) * v;
	return std::sqrt(sum / std::max<double>(1.0, static_cast<double>(x.size())));
}

double decibels(double pascals) { return 20.0 * std::log10(std::max(pascals, 1e-9) / 2e-5); }

/** Share of the energy above a frequency, from a first-order split: enough to tell bright from dull. */
double brightness(const std::vector<float>& x, float hertz)
{
	float low = 0.0f;
	const float pole = poleFor(hertz, kRate);
	double high = 0.0, all = 0.0;
	for (float v : x) { low += (v - low) * pole; high += static_cast<double>(v - low) * (v - low); all += static_cast<double>(v) * v; }
	return high / std::max(1e-12, all);
}

struct Bench
{
	EngineLayout layout;
	std::unique_ptr<EngineSound> engine = std::make_unique<EngineSound>();
	SoundInput input;
	std::vector<float> exhaust, intake, mechanical;

	explicit Bench(const EngineLayout& l) : layout(l) { engine->setup(l, kRate); input.engineRpm = l.idleRpm; input.filling = 0.1f; }
	/** Holds one state for a while and keeps the sound of the last part. */
	void hold(float rpm, float filling, double settle, double seconds)
	{
		input.engineRpm = rpm;
		input.filling = filling;
		input.boost = layout.turbo ? filling : 0.0f;
		run(settle);
		run(seconds);
	}
	void run(double seconds)
	{
		const int blocks = static_cast<int>(seconds * kRate / 64.0);
		exhaust.assign(static_cast<std::size_t>(blocks) * 64, 0.0f);
		intake = mechanical = exhaust;
		for (int b = 0; b < blocks; ++b)
		{
			const std::size_t at = static_cast<std::size_t>(b) * 64;
			engine->render(input, &exhaust[at], &intake[at], &mechanical[at], 64);
		}
	}
};
} // namespace

TEST("loud waves: harmonics grow as theory says, and no energy is made")
{
	// Fubini's solution for a plane wave of finite strength: harmonic n is 2 J_n(n s) / (n s) of the sine that entered, s = distance over the distance at which the shock forms.
	const float delay = 90.0f;
	constexpr int kPeriod = 192;
	for (const float amplitude : {0.05f, 0.1f, 0.2f, 0.35f})
	{
		auto wave = std::make_unique<LoudWave>();
		wave->clear(delay);
		std::vector<double> out;
		for (unsigned i = 0; i < kPeriod * 40; ++i)
		{
			out.push_back(wave->read(i, delay));
			wave->push(i, amplitude * std::sin(static_cast<float>(kTwoPi) * static_cast<float>(i % kPeriod) / kPeriod), delay);
		}
		const auto harmonic = [&](int n) {
			double a = 0.0, b = 0.0;
			for (std::size_t i = out.size() - kPeriod * 20; i < out.size(); ++i) { const double p = kTwoPi * n * static_cast<double>(i) / kPeriod; a += out[i] * std::cos(p); b += out[i] * std::sin(p); }
			return std::sqrt(a * a + b * b) / (kPeriod * 10);
		};
		const double shock = 0.873 * amplitude * delay * kTwoPi / kPeriod;
		// Bessel functions from their series: the arguments are small.
		const auto bessel = [](int n, double x) { double term = 1.0, sum = 0.0; for (int k = 1; k <= n; ++k) term *= 0.5 * x / k; for (int k = 0; k < 20; ++k) { sum += term; term *= -0.25 * x * x / ((k + 1.0) * (k + 1.0 + n)); } return sum; };
		const auto theory = [&](int n) { return amplitude * 2.0 * bessel(n, n * shock) / (n * shock); };
		SHOW("strength %.2f of a shock: second harmonic %.1f %% (theory %.1f), third %.1f %% (%.1f)", shock, 100 * harmonic(2) / amplitude, 100 * theory(2) / amplitude, 100 * harmonic(3) / amplitude, 100 * theory(3) / amplitude);
		EXPECT_NEAR(harmonic(2) / amplitude, theory(2) / amplitude, 0.012);
		EXPECT_NEAR(harmonic(3) / amplitude, theory(3) / amplitude, 0.012);
	}
	Noise noise;
	double worst = 0.0;
	for (const float delaySamples : {31.3f, 90.0f, 220.0f})
		for (const float amplitude : {0.03f, 0.3f, 1.0f})
			for (const float pole : {0.02f, 0.15f, 1.0f})
			{
				auto wave = std::make_unique<LoudWave>();
				wave->clear(delaySamples);
				double in = 0.0, out = 0.0;
				float soft = 0.0f;
				for (unsigned i = 0; i < 60000; ++i)
				{
					const float y = wave->read(i, delaySamples);
					soft += (noise.bell() - soft) * pole;
					const float x = std::max(-0.7f, amplitude * soft / std::sqrt(pole));
					wave->push(i, x, delaySamples);
					in += static_cast<double>(x) * x;
					out += static_cast<double>(y) * y;
				}
				worst = std::max(worst, out / in);
			}
	SHOW("noise through a pipe: energy out / energy in at most %.4f", worst);
	EXPECT(worst < 1.002);
}

TEST("V12: each bank plays the note of a straight six")
{
	Bench b(makeSVJEngine());
	b.hold(7200.0f, 1.0f, 0.6, 1.0);
	// 120 revolutions per second: a bank of six fires three times per turn, both banks six times.
	const double order3 = level(b.exhaust, 360.0), order6 = level(b.exhaust, 720.0), order1 = level(b.exhaust, 120.0), half = level(b.exhaust, 60.0);
	SHOW("7200 rpm, full load: %.0f dB in all, order 3 %.0f dB, order 6 %.0f dB, order 1 %.0f dB, half order %.0f dB", decibels(rms(b.exhaust)), decibels(order3), decibels(order6), decibels(order1), decibels(half));
	EXPECT(std::max(order3, order6) > 4.0 * order1);
	EXPECT(std::max(order3, order6) > 8.0 * half);
}

TEST("V8: uneven firing within each bank gives the burble")
{
	Bench b(makeRS6Engine());
	b.hold(3000.0f, 0.9f, 0.6, 1.0);
	// 50 revolutions per second. Firing order 4 = 200 Hz; the orders 1.5 and 2.5 come from the 90-180-270-180 rhythm of a cross-plane bank.
	const double order4 = level(b.exhaust, 200.0), order15 = level(b.exhaust, 75.0), order25 = level(b.exhaust, 125.0);
	SHOW("3000 rpm, load: %.0f dB in all, order 4 %.0f dB, order 1.5 %.0f dB, order 2.5 %.0f dB", decibels(rms(b.exhaust)), decibels(order4), decibels(order15), decibels(order25));
	EXPECT(order15 + order25 > 0.12 * order4);
	EXPECT(order4 > 0.05 * rms(b.exhaust));
}

TEST("engine sound: louder and brighter with load and speed, quiet at idle, silent when stopped")
{
	for (const bool svj : {false, true})
	{
		Bench b(svj ? makeSVJEngine() : makeRS6Engine());
		const float top = 0.93f * b.layout.limiterRpm;
		b.hold(b.layout.idleRpm, 0.1f, 1.0, 1.0);
		const double idle = decibels(rms(b.exhaust)), idleBlock = decibels(rms(b.mechanical));
		b.hold(0.5f * top, 0.15f, 0.5, 0.5);
		const double cruise = decibels(rms(b.exhaust));
		b.hold(0.5f * top, 1.0f, 0.5, 0.5);
		const double pull = decibels(rms(b.exhaust));
		b.hold(top, 1.0f, 0.5, 0.5);
		const double full = decibels(rms(b.exhaust)), bright = brightness(b.exhaust, 2000.0f), air = decibels(rms(b.intake)), block = decibels(rms(b.mechanical));
		double peak = 0.0, mean = 0.0;
		for (float v : b.exhaust) { peak = std::max(peak, static_cast<double>(std::abs(v))); mean += v; }
		mean /= static_cast<double>(b.exhaust.size());
		b.input.burn = 0.0f;
		b.hold(0.0f, 0.0f, 1.5, 0.3);
		const double off = decibels(rms(b.exhaust) + rms(b.intake) + rms(b.mechanical));
		SHOW("%s at one metre: idle %.0f dB (block %.0f), cruise %.0f, pull %.0f, full speed %.0f (intake %.0f, block %.0f, peak %.0f Pa), stopped %.0f", svj ? "SVJ" : "RS6", idle, idleBlock, cruise, pull, full, air, block, peak, off);
		EXPECT(idle > 62.0 && idle < 88.0);
		EXPECT(cruise > idle + 6.0);
		EXPECT(pull > cruise + 3.0);
		EXPECT(full > pull);
		EXPECT(full < 126.0);
		EXPECT(bright > 0.02);
		EXPECT(std::abs(mean) < 0.02 * peak);
		EXPECT(std::isfinite(peak));
		EXPECT(off < 35.0);
	}
}

TEST("engine gas exchange: what goes in comes out, and pressures are those of real engines")
{
	for (const bool svj : {false, true})
	{
		Bench b(svj ? makeSVJEngine() : makeRS6Engine());
		b.input.engineRpm = 0.75f * b.layout.limiterRpm;
		b.input.filling = 1.0f;
		b.input.boost = svj ? 0.0f : 1.0f;
		b.run(1.0);
		float highest = 0.0f, lowest = 100.0f, plenum = 0.0f;
		float one = 0.0f;
		for (int i = 0; i < 4800; ++i)
		{
			b.engine->render(b.input, &one, nullptr, nullptr, 1);
			highest = std::max(highest, b.engine->cylinderPressure(0));
			lowest = std::min(lowest, b.engine->cylinderPressure(0));
			plenum = std::max(plenum, b.engine->plenumPressure());
		}
		SHOW("%s: cylinder between %.2f and %.0f atm, plenum %.2f atm", svj ? "SVJ" : "RS6", static_cast<double>(lowest), static_cast<double>(highest), static_cast<double>(plenum));
		EXPECT(highest > 40.0f && highest < 140.0f);
		EXPECT(lowest > 0.3f && lowest < 2.0f);
		EXPECT(svj ? (plenum > 0.85f && plenum < 1.2f) : (plenum > 1.7f && plenum < 2.5f));
	}
}
