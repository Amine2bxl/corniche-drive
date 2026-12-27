#include "Corniche/CarSound.h"

namespace corniche
{
namespace
{
constexpr float kTurn = 6.2831853f;

inline float unit(float v) { return std::min(1.0f, std::max(0.0f, v)); }

/** Follows the ear: a whisper and a V12 at full cry are 60 dB apart, loudspeakers are not. Quiet scenes are raised, loud ones lowered, slowly. */
constexpr float kEar = 0.45f;

/** Transparent below 0.6, never beyond 1. */
inline float soft(float x)
{
	const float a = std::abs(x);
	if (a < 0.6f) return x;
	const float over = (a - 0.6f) / 0.4f;
	return std::copysign(0.6f + 0.4f * over / (1.0f + over), x);
}
} // namespace

CabinSpec makeRS6Cabin()
{
	CabinSpec c;
	c.exhaust = {0.032f, 260.0f};
	c.intake = {0.05f, 900.0f};
	c.block = {0.045f, 750.0f};
	c.tyres = {0.040f, 260.0f};
	c.gears = {0.04f, 1500.0f};
	c.wind = 2.4e-5f;
	c.thump = 0.25f;
	return c;
}

CabinSpec makeSVJCabin()
{
	CabinSpec c;
	c.exhaust = {0.075f, 900.0f};
	c.intake = {0.30f, 2200.0f};
	c.block = {0.30f, 2600.0f};
	c.tyres = {0.085f, 480.0f};
	c.gears = {0.30f, 3000.0f};
	c.wind = 7.5e-5f;
	c.thump = 0.9f;
	return c;
}

void TyreSound::setup(float sampleRate, unsigned seed)
{
	*this = TyreSound{};
	rate = sampleRate;
	dt = 1.0f / rate;
	noise.state = 0x51ED270Bu * (seed * 2u + 1u);
	hum.bandPass(870.0f, 0.75f, rate);
	scrubbing.bandPass(1450.0f, 0.55f, rate);
	spray.highPass(2600.0f, 0.6f, rate);
	pads.bandPass(2300.0f, 1.2f, rate);
	stoneLow.bandPass(1300.0f, 2.2f, rate);
	stoneHigh.bandPass(3400.0f, 2.8f, rate);
	rumblePole = poleFor(170.0f, rate);
}

void TyreSound::render(const SoundWheel& wheel, float* out, int samples)
{
	const float perSample = 1.0f / static_cast<float>(samples), v = std::abs(wheel.rollingSpeed), load = std::min(2.5f, wheel.load / 4500.0f);
	const float wet = unit(wheel.waterMm / 0.6f), hard = 1.0f - unit(wheel.loose), touching = load > 0.02f ? 1.0f : 0.0f;
	// Sound pressure of a rolling tyre grows by some ten decibels each time the speed doubles.
	const float rolling = touching * 0.30f * std::pow(v / 22.2f, 1.75f) * std::pow(std::max(load, 0.05f), 0.3f);
	const float sliding = touching * unit((wheel.saturation - 0.80f) / 0.35f) * std::min(1.0f, wheel.slideSpeed / 0.6f);
	humLevel.aim(3.4f * rolling * hard * (0.75f + 0.5f * wheel.roughness), perSample);
	rumbleLevel.aim(9.0f * rolling * (0.35f + 1.6f * wheel.roughness), perSample);
	scrubLevel.aim(1.5f * load * sliding * std::min(1.6f, 0.35f * std::sqrt(wheel.slideSpeed)) * (0.35f + 0.65f * hard), perSample);
	sprayLevel.aim(touching * wet * 0.75f * std::min(3.0f, v * v / 490.0f), perSample);
	padLevel.aim(0.10f * wheel.brake * std::min(1.0f, v / 4.0f) / (1.0f + 0.08f * v), perSample);
	stoneLevel.aim(touching * (1.0f - hard) * std::min(2.2f, 0.10f * v + 0.45f * std::min(4.0f, wheel.slideSpeed)), perSample);
	slide.aim(wheel.slideSpeed, perSample);
	drive.aim(9000.0f * sliding * hard * (1.0f - 0.93f * wet) * std::pow(std::max(load, 0.05f), 0.6f), perSample);

	// Squeal: the tread sticks and slips against the road, and the friction that falls with speed feeds three ways in which the tyre rings.
	drift += (noise.next() - drift) * 0.02f;
	constexpr std::array<float, 3> kHertz{655.0f, 905.0f, 1390.0f}, kShare{1.0f, 0.75f, 0.42f};
	const float pull = 1.0f + 0.35f * drift - 0.06f * (load - 1.0f) - 0.006f * std::min(12.0f, wheel.slideSpeed);
	for (std::size_t m = 0; m < omega.size(); ++m) omega[m] = kTurn * kHertz[m] * pull;
	const bool ringing = drive.now > 1.0f || drive.step > 0.0f || std::abs(velocity[0]) + std::abs(velocity[1]) + std::abs(velocity[2]) > 1e-4f;
	const float squealGain = 0.62f / (1.0f + 0.30f * wheel.slideSpeed);
	const float grain = std::min(0.5f, v * 0.9f * dt * 60.0f); // stones per sample

	for (int i = 0; i < samples; ++i)
	{
		const float n = noise.next();
		rumble += (n - rumble) * rumblePole;
		rumble2 += (rumble - rumble2) * rumblePole;
		float p = hum.run(n) * humLevel.next() + rumble2 * rumbleLevel.next() + scrubbing.run(n) * scrubLevel.next() + spray.run(n) * sprayLevel.next() + pads.run(n) * padLevel.next();
		const float gravel = stoneLevel.next();
		if (gravel > 1e-4f)
		{
			if (0.5f + 0.5f * noise.next() < grain) { const float size = noise.next(); stone += size * size * size * 9.0f; }
			stone *= 0.82f;
			p += gravel * (stoneLow.run(stone) + 0.8f * stoneHigh.run(stone));
		}
		const float slip = slide.next(), force = drive.next();
		if (ringing)
		{
			wobble += (noise.next() - wobble) * 0.008f;
			const float smooth = 0.5f + 0.12f * slip;
			const float z = (slip * (1.0f + 2.2f * wobble) - velocity[0] - velocity[1] - velocity[2]) / smooth;
			const float f = force * 2.0f * z / (1.0f + z * z);
			float sum = 0.0f;
			for (std::size_t m = 0; m < omega.size(); ++m)
			{
				velocity[m] += dt * (f * kShare[m] - 0.026f * omega[m] * velocity[m] - omega[m] * omega[m] * position[m]);
				position[m] += dt * velocity[m];
				sum += velocity[m];
			}
			p += squealGain * sum;
		}
		out[i] += p;
	}
}

void SplashSound::setup(float sampleRate)
{
	*this = SplashSound{};
	rate = sampleRate;
	noise.state = 0x2F6E2B1u;
	hiss.bandPass(1700.0f, 0.45f, rate);
	blowPole = poleFor(150.0f, rate);
}

void SplashSound::render(float strength, float* out, int samples)
{
	if (strength <= 0.0f && blow < 1e-4f && fall < 1e-4f) return;
	const float wanted = unit(strength), perSample = 1.0f / rate;
	const float rise = 1.0f - std::exp(-perSample / 0.008f), blowDies = 1.0f - std::exp(-perSample / 0.22f), fallDies = 1.0f - std::exp(-perSample / 0.90f);
	for (int i = 0; i < samples; ++i)
	{
		blow += (wanted - blow) * (wanted > blow ? rise : blowDies);
		fall += (wanted - fall) * (wanted > fall ? rise : fallDies);
		const float n = noise.next();
		soft += (n - soft) * blowPole + 1e-20f;
		softer += (soft - softer) * blowPole + 1e-20f;
		out[i] += 26.0f * blow * blow * softer + 1.6f * fall * fall * hiss.run(n);
	}
}

void SoundPath::setup(float sampleRate)
{
	line.fill(0.0f);
	rate = sampleRate;
	at = 0;
	distance = -1.0f;
	closing = air = echo = veil = spreading = 0.0f;
}

float SoundPath::read(float delay) const
{
	const auto whole = static_cast<unsigned>(delay);
	const float t = delay - static_cast<float>(whole);
	const unsigned i = at - whole;
	const float y0 = line[(i + 1) & kMask], y1 = line[i & kMask], y2 = line[(i - 1) & kMask], y3 = line[(i - 2) & kMask];
	return y1 + 0.5f * t * (y2 - y0 + t * (2.0f * y0 - 5.0f * y1 + 4.0f * y2 - y3 + t * (3.0f * (y1 - y2) + y3 - y0)));
}

void SoundPath::render(float* samples, int count, float metres, float muffled)
{
	const float reach = static_cast<float>(kLine - 64) / rate * 343.0f;
	const float wanted = std::min(std::max(metres, 0.5f), reach);
	// The host tells the distance once per picture. It is followed like a weight on a spring: no step in the pitch. A cut of the camera jumps.
	if (distance < 0.0f || std::abs(wanted - distance) > 25.0f) { distance = wanted; closing = 0.0f; }
	const float dt = 1.0f / rate, ground = 4.0f * 0.4f * 1.3f;
	const float airPole = poleFor(std::max(1800.0f, 20000.0f / (1.0f + distance / 45.0f)), rate);
	const float veilPole = poleFor(20000.0f * std::pow(0.03f, unit(muffled)), rate), veilGain = 1.0f - 0.62f * unit(muffled), echoPole = poleFor(3500.0f, rate);
	constexpr float kSpring = 22.0f;
	// Pressure falls by half each time the distance doubles, and the loudness of the voices is already compressed: the same exponent applies here.
	const float spreadingWanted = std::pow(std::max(distance, 1.0f), kEar - 1.0f), spreadingStep = (spreadingWanted - spreading) / static_cast<float>(count);
	for (int i = 0; i < count; ++i)
	{
		spreading += spreadingStep;
		closing += dt * kSpring * (kSpring * (wanted - distance) - 2.0f * closing);
		distance = std::min(std::max(distance + dt * closing, 0.5f), reach);
		line[++at & kMask] = samples[i];
		// What is heard now left the car when it was further away, or nearer: the delay follows from the distance at that moment.
		const float perMetre = rate / (343.0f + std::min(std::max(closing, -150.0f), 150.0f));
		const float direct = read(2.0f + std::min(distance * perMetre, static_cast<float>(kLine - 32)));
		const float longer = ground / (distance + std::sqrt(distance * distance + ground)); // how much further by way of the road
		const float bounced = read(2.0f + std::min((distance + longer) * perMetre, static_cast<float>(kLine - 32)));
		echo += (bounced - echo) * echoPole + 1e-20f;
		air += (0.78f * direct + 0.45f * echo - air) * airPole + 1e-20f;
		veil += (air - veil) * veilPole + 1e-20f;
		samples[i] = veil * veilGain * spreading;
	}
}

void CarVoice::setup(VoicePlace where, const EngineLayout& engineLayout, const CabinSpec& cabin, float sampleRate)
{
	place = where;
	layout = engineLayout;
	walls = cabin;
	rate = sampleRate;
	const unsigned parts = where == VoicePlace::Tail ? EngineSound::Exhaust : (where == VoicePlace::EngineBay ? EngineSound::Intake | EngineSound::Mechanical : EngineSound::All);
	if (where != VoicePlace::FrontAxle && where != VoicePlace::RearAxle) engine.setup(layout, rate, parts, 1u + static_cast<unsigned>(where));
	for (std::size_t i = 0; i < tyres.size(); ++i) tyres[i].setup(rate, 11u + static_cast<unsigned>(i));
	sea.setup(rate);
	path.setup(rate);
	const std::array<CabinSpec::Path, 5> paths{walls.exhaust, walls.intake, walls.block, walls.tyres, walls.gears};
	for (std::size_t i = 0; i < paths.size(); ++i)
	{
		wall[i].lowPass(paths[i].hertz, 0.7f, rate);
		wallSteep[i].lowPass(3.0f * paths[i].hertz, 0.7f, rate);
	}
	hiss.bandPass(5200.0f, 0.8f, rate);
	vent.bandPass(1700.0f, 0.6f, rate);
	thumpLow.bandPass(52.0f, 1.6f, rate);
	thumpHigh.bandPass(118.0f, 2.2f, rate);
}

void CarVoice::drivelineBlock(const SoundInput& input, float* gears, float* thumps, int frames)
{
	const float dt = 1.0f / rate, perFrame = 1.0f / static_cast<float>(frames), seconds = static_cast<float>(frames) * dt;
	// Final drive: the pinion teeth meet the ring gear, louder under torque.
	const float turning = std::abs(input.outputRpm) / 60.0f, whineWanted = 0.16f * layout.gearWhine * std::sqrt(std::abs(input.torque)) * std::min(1.0f, turning / 45.0f);
	const float whineStep = (whineWanted - whineLevel) * perFrame, whineTurn = 11.0f * turning * dt;
	// Turbochargers: the note of the shaft, the rush of the air, and the valve that lets the pressure go when the driver lifts.
	const float spin = layout.turbo ? 0.22f + 0.78f * std::sqrt(unit(input.boost)) : 0.0f, flow = unit(input.engineRpm / layout.limiterRpm) * input.filling;
	const float whistleWanted = layout.turbo ? 0.22f * input.boost * flow : 0.0f, whistleStep = (whistleWanted - whistleLevel) * perFrame, whistleTurn = 2150.0f * spin * dt;
	const float drop = layout.turbo && input.throttle < 0.25f ? std::max(0.0f, lastBoost - input.boost) / seconds : 0.0f;
	lastBoost = input.boost;
	ventLevel += (std::min(1.0f, 0.30f * drop) - ventLevel) * (1.0f - std::exp(-seconds / 0.035f));
	// A torque that comes back at once makes the whole driveline ring.
	thumpFeed += 26.0f * (input.torque - lastTorque);
	lastTorque = input.torque;
	for (int i = 0; i < frames; ++i)
	{
		whineLevel += whineStep;
		whistleLevel += whistleStep;
		whine += whineTurn;
		if (whine >= 1.0f) whine -= std::floor(whine);
		whistle += whistleTurn;
		if (whistle >= 1.0f) whistle -= std::floor(whistle);
		const float n = noise.next();
		gears[i] = whineLevel * (std::sin(kTurn * whine) + 0.35f * std::sin(2.0f * kTurn * whine)) + whistleLevel * (0.8f * std::sin(kTurn * whistle) + 1.6f * hiss.run(n)) + 1.7f * ventLevel * vent.run(n);
		const float hit = thumpFeed * 0.02f;
		thumpFeed -= hit;
		thumps[i] = thumpLow.run(hit) + 0.5f * thumpHigh.run(hit);
	}
}

void CarVoice::renderBlock(const SoundInput& input, float* left, float* right, int frames)
{
	std::array<float, kBlock> a{}, b{}, c{}, d{}, e{};
	const auto count = static_cast<std::size_t>(frames);
	switch (place)
	{
	case VoicePlace::Tail:
		engine.render(input, left, nullptr, nullptr, frames);
		return;
	case VoicePlace::EngineBay:
		engine.render(input, nullptr, a.data(), b.data(), frames);
		drivelineBlock(input, c.data(), d.data(), frames);
		for (std::size_t i = 0; i < count; ++i) left[i] = a[i] + b[i] + c[i] + 0.5f * d[i];
		return;
	case VoicePlace::FrontAxle:
	case VoicePlace::RearAxle:
	{
		const std::size_t first = place == VoicePlace::FrontAxle ? 0 : 2;
		std::fill(left, left + frames, 0.0f);
		tyres[first].render(input.wheels[first], left, frames);
		tyres[first + 1].render(input.wheels[first + 1], left, frames);
		if (place == VoicePlace::FrontAxle) sea.render(input.splash, left, frames);
		return;
	}
	case VoicePlace::Cabin:
		break;
	}

	// Inside: each source loses its high notes on the way through metal, wool and glass.
	engine.render(input, a.data(), b.data(), c.data(), frames);
	drivelineBlock(input, d.data(), e.data(), frames);
	std::array<std::array<float, kBlock>, 2> road{};
	for (std::size_t w = 0; w < kWheels; ++w) tyres[w].render(input.wheels[w], road[w % 2].data(), frames);
	sea.render(input.splash, d.data(), frames);
	const float dt = 1.0f / rate, windWanted = walls.wind * input.airSpeed * input.airSpeed, windStep = (windWanted - windLevel) / static_cast<float>(frames);
	const float windPole = poleFor(240.0f + 11.0f * input.airSpeed, rate), gustPole = 1.0f - std::exp(-kTurn * 0.9f * dt * static_cast<float>(frames));
	gust += (noise.bell() - gust) * gustPole;
	const float turbulence = 1.0f + 0.9f * std::min(1.0f, std::max(-0.7f, gust * 1.6f));
	for (std::size_t i = 0; i < count; ++i)
	{
		const auto through = [&](std::size_t k, float x, float gainThrough) { return gainThrough * wallSteep[k].run(wall[k].run(x)); };
		const float middle = through(0, a[i], walls.exhaust.gain) + through(1, b[i], walls.intake.gain) + through(2, c[i], walls.block.gain) + through(4, d[i], walls.gears.gain) + walls.thump * 0.35f * e[i];
		const float both = through(3, road[0][i] + road[1][i], walls.tyres.gain);
		const float side = 0.5f * walls.tyres.gain * (road[0][i] - road[1][i]);
		spread += (side - spread) * 0.06f + 1e-20f;
		windLevel += windStep;
		for (std::size_t s = 0; s < 2; ++s)
		{
			windSoft[s] += (noise.next() - windSoft[s]) * windPole;
			windSofter[s] += (windSoft[s] - windSofter[s]) * windPole;
		}
		const float air = windLevel * turbulence * 7.0f;
		left[i] = middle + both + spread + air * windSofter[0];
		right[i] = middle + both - spread + air * windSofter[1];
	}
}

void CarVoice::render(float* out, int frames)
{
	const bool stereo = place == VoicePlace::Cabin;
	std::array<float, kBlock> left{}, right{};
	for (int done = 0; done < frames;)
	{
		const int n = std::min(kBlock, frames - done);
		const float seconds = static_cast<float>(n) / rate;
		const SoundInput& input = feed.advance(static_cast<Real>(seconds));
		const float volumeBefore = volume, volumeWanted = unit(wantedVolume.load(std::memory_order_relaxed));
		volume += std::min(std::max(volumeWanted - volume, -seconds / 0.12f), seconds / 0.12f);
		if (volume <= 0.0f && volumeBefore <= 0.0f)
		{
			std::fill(out + done * channels(), out + (done + n) * channels(), 0.0f);
			done += n;
			continue;
		}
		renderBlock(input, left.data(), right.data(), n);
		if (engine.cracks() != crackCount.load(std::memory_order_relaxed))
		{
			crackStrength.store(engine.lastCrack(), std::memory_order_relaxed);
			crackCount.store(engine.cracks(), std::memory_order_release);
		}

		float sum = 0.0f;
		for (int i = 0; i < n; ++i) sum += left[static_cast<std::size_t>(i)] * left[static_cast<std::size_t>(i)];
		const float power = sum / static_cast<float>(n);
		measured += (power - measured) * (1.0f - std::exp(-seconds / (power > measured ? 0.10f : 0.70f)));
		loudness = std::sqrt(std::max(0.0f, measured));
		const float reference = stereo ? 0.30f : 0.10f; // share of full scale for one pascal
		const float wantedGain = reference * std::pow(std::max(loudness, 0.004f), -kEar), step = (wantedGain - gain) / static_cast<float>(n);
		if (gain <= 0.0f) gain = wantedGain;
		// The first moments, while the gas settles in the pipes, stay unheard.
		const float gateWanted = input.time > 0.0 ? std::min(1.0f, gate + seconds / 0.30f) : 0.0f, gateStep = (gateWanted - gate) / static_cast<float>(n);
		for (int i = 0; i < n; ++i)
		{
			const auto k = static_cast<std::size_t>(i);
			gain += step;
			gate += gateStep;
			const float g = gain * gate * gate * (volumeBefore + (volume - volumeBefore) * static_cast<float>(i) / static_cast<float>(n));
			left[k] *= g;
			right[k] *= g;
		}
		if (stereo)
			for (int i = 0; i < n; ++i)
			{
				out[2 * (done + i)] = soft(left[static_cast<std::size_t>(i)]);
				out[2 * (done + i) + 1] = soft(right[static_cast<std::size_t>(i)]);
			}
		else
		{
			path.render(left.data(), n, listenerMetres.load(std::memory_order_relaxed), listenerMuffled.load(std::memory_order_relaxed));
			for (int i = 0; i < n; ++i) out[done + i] = soft(left[static_cast<std::size_t>(i)]);
		}
		done += n;
	}
}
} // namespace corniche
