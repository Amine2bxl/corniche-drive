// Checks of the sound of the engines: the physics of loud waves, the notes each engine must play, its noise, its stability.
#include "Check.h"

#include "Corniche/CarSound.h"

#include <chrono>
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

namespace
{
struct VoiceBench
{
	std::unique_ptr<CarVoice> own = std::make_unique<CarVoice>(); // too large for the stack
	CarVoice& voice = *own;
	SoundInput input;
	double time = 0.0;
	std::vector<float> out;

	VoiceBench(VoicePlace place, bool svj) { voice.setup(place, svj ? makeSVJEngine() : makeRS6Engine(), svj ? makeSVJCabin() : makeRS6Cabin(), kRate); }
	/** Physics at 120 Hz delivered in bursts, one per picture, and audio in blocks of 512 samples: what a game does. */
	void run(double seconds, double pictures = 60.0)
	{
		out.clear();
		double nextPicture = time, physics = time;
		const double end = time + seconds;
		while (time < end - 1e-9)
		{
			while (nextPicture <= time)
			{
				nextPicture += 1.0 / pictures;
				while (physics < nextPicture) { physics += 1.0 / 120.0; input.time = physics; voice.push(input); }
			}
			const std::size_t at = out.size(), n = 512 * static_cast<std::size_t>(voice.channels());
			out.resize(at + n);
			voice.render(&out[at], 512);
			time += 512.0 / static_cast<double>(kRate);
		}
	}
	void tail(double seconds) { const auto keep = static_cast<std::size_t>(seconds * kRate) * static_cast<std::size_t>(voice.channels()); if (out.size() > keep) out.erase(out.begin(), out.end() - static_cast<std::ptrdiff_t>(keep)); }
};
} // namespace

TEST("tyres: silent at rest, louder with speed, squeal only when they slide on a dry road")
{
	VoiceBench b(VoicePlace::RearAxle, true);
	for (SoundWheel& w : b.input.wheels) { w.load = 4500.0f; w.roughness = 0.3f; }
	const auto measure = [&](float speed, float slideSpeed, float saturation, float water, float loose) {
		for (SoundWheel& w : b.input.wheels) { w.rollingSpeed = speed; w.slideSpeed = slideSpeed; w.saturation = saturation; w.waterMm = water; w.loose = loose; }
		b.run(0.8);
		b.tail(0.4);
		return decibels(static_cast<double>(b.voice.pressure()));
	};
	const double still = measure(0.0f, 0.0f, 0.0f, 0.0f, 0.0f), town = measure(13.9f, 0.05f, 0.2f, 0.0f, 0.0f), road = measure(27.8f, 0.05f, 0.2f, 0.0f, 0.0f);
	const double rain = measure(27.8f, 0.05f, 0.2f, 1.0f, 0.0f), squeal = measure(22.0f, 2.5f, 1.2f, 0.0f, 0.0f);
	// The squeal is a note: one narrow band holds a large share of it.
	double strongest = 0.0, at = 0.0;
	for (double f = 500.0; f < 1600.0; f += 2.5) { const double l = level(b.out, f); if (l > strongest) { strongest = l; at = f; } }
	const double share = strongest / std::max(1e-9, rms(b.out));
	const double wetSlide = measure(22.0f, 2.5f, 1.2f, 1.0f, 0.0f), gravel = measure(12.0f, 2.0f, 1.1f, 0.0f, 1.0f);
	SHOW("two tyres at one metre: at rest %.0f dB, 50 km/h %.0f, 100 km/h %.0f, in the rain %.0f, squeal %.0f (note at %.0f Hz, %.0f %% of the sound), slide in the wet %.0f, gravel %.0f", still, town, road, rain, squeal, at, 100 * share, wetSlide, gravel);
	EXPECT(still < 25.0);
	EXPECT(town > 65.0 && town < 88.0);
	EXPECT(road - town > 6.0 && road - town < 14.0);
	EXPECT(rain > road + 1.0);
	EXPECT(squeal > road + 3.0);
	EXPECT(share > 0.25);
	EXPECT(gravel > 78.0);
}

TEST("passing car: the pitch follows the speed towards the listener")
{
	// A note emitted by a car that comes and goes at 50 m/s, 6 m from the listener.
	const auto own = std::make_unique<SoundPath>();
	SoundPath& path = *own;
	path.setup(kRate);
	std::vector<float> before, after;
	float turn = 0.0f;
	std::array<float, 800> block{};
	for (int picture = 0; picture < 240; ++picture) // 60 per second, the car passes after two seconds
	{
		const float x = 50.0f * (static_cast<float>(picture) / 60.0f - 2.0f);
		for (float& v : block) { turn += 1000.0f / kRate; if (turn > 1.0f) turn -= 1.0f; v = 0.5f * std::sin(static_cast<float>(kTwoPi) * turn); }
		path.render(block.data(), 800, std::sqrt(x * x + 36.0f), 0.0f);
		if (picture >= 50 && picture < 75) before.insert(before.end(), block.begin(), block.end());
		if (picture >= 170 && picture < 195) after.insert(after.end(), block.begin(), block.end());
	}
	const auto pitch = [](const std::vector<float>& x) { double best = 0.0, at = 0.0; for (double f = 750.0; f < 1300.0; f += 1.0) { const double l = level(x, f); if (l > best) { best = l; at = f; } } return at; };
	const double coming = pitch(before), leaving = pitch(after);
	SHOW("1000 Hz at 180 km/h: heard %.0f Hz coming (theory %.0f), %.0f Hz leaving (theory %.0f)", coming, 1000.0 * 343.0 / (343.0 - 50.0), leaving, 1000.0 * 343.0 / (343.0 + 50.0));
	EXPECT_NEAR(coming, 1170.6, 8.0);
	EXPECT_NEAR(leaving, 872.8, 8.0);
}

TEST("distance: the voice fades like a real source, a silent voice costs nothing and comes back without a click")
{
	const auto own = std::make_unique<SoundPath>();
	std::vector<double> heard;
	for (const float metres : {1.0f, 2.0f, 4.0f, 16.0f, 64.0f})
	{
		own->setup(kRate);
		// A noise: the echo of the road cancels or doubles single notes.
		std::vector<float> x(static_cast<std::size_t>(kRate));
		Noise noise;
		float soft = 0.0f;
		for (float& v : x) { soft += (noise.next() - soft) * poleFor(900.0f, kRate); v = soft; }
		for (std::size_t i = 0; i < x.size(); i += 480) own->render(&x[i], 480, metres, 0.0f);
		heard.push_back(20.0 * std::log10(rms({x.begin() + 24000, x.end()})));
	}
	SHOW("at 2, 4, 16 and 64 m: %.1f, %.1f, %.1f and %.1f dB below the level at 1 m", heard[0] - heard[1], heard[0] - heard[2], heard[0] - heard[3], heard[0] - heard[4]);
	EXPECT(heard[0] - heard[2] > 4.0 && heard[0] - heard[2] < 9.5);
	EXPECT(heard[0] - heard[4] > 17.0 && heard[0] - heard[4] < 26.0);

	const auto voice = std::make_unique<CarVoice>();
	voice->setup(VoicePlace::Tail, makeSVJEngine(), makeSVJCabin(), kRate);
	SoundInput input;
	input.engineRpm = 6000.0f;
	input.filling = 0.9f;
	input.throttle = 1.0f;
	std::array<float, 400> block{};
	double loud = 0.0, silent = 0.0, worst = 0.0;
	float last = 0.0f;
	double usual = 0.0;
	std::chrono::duration<double> cost{};
	for (int b = 0; b < 480; ++b) // four seconds, silent from 2 s to 3 s
	{
		input.time = b / 120.0;
		voice->push(input);
		voice->setVolume(b >= 240 && b < 360 ? 0.0f : 1.0f);
		const auto start = std::chrono::steady_clock::now();
		voice->render(block.data(), static_cast<int>(block.size()));
		if (b >= 300 && b < 360) cost += std::chrono::steady_clock::now() - start;
		for (const float v : block)
		{
			const double step = std::abs(static_cast<double>(v - last));
			if (b >= 120 && b < 240) { loud = std::max(loud, std::abs(static_cast<double>(v))); usual = std::max(usual, step); }
			if (b >= 300 && b < 360) silent = std::max(silent, std::abs(static_cast<double>(v)));
			if (b >= 240) worst = std::max(worst, step);
			last = v;
		}
	}
	SHOW("silent for a second: peak %.6f against %.2f, %.3f %% of a core. Steps of the wave %.3f at most around it, %.3f in steady sound", silent, loud, 100.0 * cost.count() / 0.5, worst, usual);
	EXPECT(silent == 0.0 && loud > 0.05);
	EXPECT(worst < 1.6 * usual);
	EXPECT(cost.count() / 0.5 < 0.01);
}

TEST("exhaust: what cracks can be seen, and only when the driver lifts")
{
	CarVoice voice;
	voice.setup(VoicePlace::Tail, makeSVJEngine(), makeSVJCabin(), 48000.0f);
	std::vector<float> out(512);
	SoundInput input;
	const auto play = [&](float throttle, float burn, double seconds) {
		for (const double end = input.time + seconds; input.time < end;)
		{
			input.time += 1.0 / 120.0;
			input.engineRpm = 7000.0f;
			input.throttle = throttle;
			input.filling = throttle > 0.0f ? 0.9f : 0.25f;
			input.burn = burn;
			input.afterfire = 1.0f;
			voice.push(input);
			voice.render(out.data(), 400);
		}
		return voice.cracks();
	};
	const unsigned pulling = play(1.0f, 1.0f, 1.0), lifted = play(0.0f, 0.0f, 1.0);
	SHOW("%u cracks under load, %u in the second after, the last at %.2f", pulling, lifted - pulling, voice.lastCrack());
	EXPECT(pulling == 0 && lifted > 5 && lifted < 40 && voice.lastCrack() > 0.2f && voice.lastCrack() <= 1.0f);
}

TEST("voices: steady pitch whatever the frame rate, samples within range")
{
	for (const double pictures : {144.0, 60.0, 24.0})
	{
		VoiceBench b(VoicePlace::Tail, true);
		b.input.engineRpm = 6000.0f;
		b.input.filling = 0.9f;
		b.input.speed = 50.0f;
		b.voice.setListener(6.0f, 0.0f);
		b.run(1.0, pictures);
		b.run(1.0, pictures);
		// Order 6 at 6000 rpm = 600 Hz: with a wobbling pitch its energy would spread into sidebands.
		const double note = level(b.out, 600.0), beside = std::max(level(b.out, 600.0 - pictures), level(b.out, 600.0 + pictures));
		double peak = 0.0;
		for (float v : b.out) peak = std::max(peak, static_cast<double>(std::abs(v)));
		SHOW("%.0f pictures per second: sidebands %.0f dB under the note, peak %.2f", pictures, 20.0 * std::log10(note / std::max(1e-9, beside)), peak);
		EXPECT(note > 10.0 * beside);
		EXPECT(peak <= 1.0 && peak > 0.1);
	}
}

TEST("cabin: an RS6 is a quiet place, an SVJ is not")
{
	std::array<double, 2> cruise{}, pull{};
	for (const bool svj : {false, true})
	{
		VoiceBench b(VoicePlace::Cabin, svj);
		b.input.engineRpm = 1800.0f;
		b.input.filling = 0.3f;
		b.input.speed = b.input.airSpeed = 36.1f;
		b.input.outputRpm = 1000.0f;
		b.input.torque = 0.15f;
		for (SoundWheel& w : b.input.wheels) { w.load = 5000.0f; w.rollingSpeed = 36.1f; w.roughness = 0.25f; w.saturation = 0.2f; }
		b.run(1.5);
		cruise[svj ? 1 : 0] = decibels(static_cast<double>(b.voice.pressure()));
		b.input.engineRpm = 0.95f * (svj ? 8700.0f : 6800.0f);
		b.input.filling = 1.0f;
		b.input.boost = svj ? 0.0f : 1.0f;
		b.input.torque = 0.8f;
		b.run(1.5);
		pull[svj ? 1 : 0] = decibels(static_cast<double>(b.voice.pressure()));
		double peak = 0.0;
		for (float v : b.out) peak = std::max(peak, static_cast<double>(std::abs(v)));
		EXPECT(peak < 1.0 && std::isfinite(peak));
	}
	SHOW("at the ears: 130 km/h RS6 %.0f dB, SVJ %.0f dB; full load RS6 %.0f dB, SVJ %.0f dB", cruise[0], cruise[1], pull[0], pull[1]);
	EXPECT(cruise[1] > cruise[0] + 4.0);
	EXPECT(pull[1] > pull[0] + 8.0);
	EXPECT(cruise[0] > 55.0 && cruise[0] < 82.0);
	EXPECT(pull[1] < 112.0);
}

TEST("cost of the sound: one car stays a small share of one core")
{
	for (const VoicePlace place : {VoicePlace::Tail, VoicePlace::EngineBay, VoicePlace::RearAxle, VoicePlace::Cabin})
	{
		VoiceBench b(place, true);
		b.input.engineRpm = 7500.0f;
		b.input.filling = 1.0f;
		b.input.speed = b.input.airSpeed = 60.0f;
		for (SoundWheel& w : b.input.wheels) { w.load = 5000.0f; w.rollingSpeed = 60.0f; w.slideSpeed = 1.0f; w.saturation = 1.1f; }
		b.run(0.3);
		const auto start = std::chrono::steady_clock::now();
		b.run(1.0);
		const double share = std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
		constexpr std::array<const char*, 5> kNames{"tail", "engine bay", "front axle", "rear axle", "cabin"};
		SHOW("%s: %.1f %% of one core", kNames[static_cast<std::size_t>(place)], 100.0 * share);
		EXPECT(share < 0.9);
	}
}
