#include "Corniche/Sound.h"

namespace corniche
{
SoundInput SoundInput::capture(Real time, const Telemetry& car, const Controls& controls, const VehicleSpec& spec)
{
	SoundInput s;
	const auto f = [](Real v) { return static_cast<float>(v); };
	s.time = time;
	s.engineRpm = f(car.engineRpm);
	s.filling = f(car.filling);
	s.boost = f(car.boost);
	s.burn = car.fuelCut || car.limiter ? 0.0f : f(saturate(car.filling > 0.01 ? car.engineLoad / car.filling : 1.0));
	s.throttle = f(saturate(controls.throttle));
	const auto m = static_cast<std::size_t>(controls.mode);
	// The flaps open with load and speed of rotation, early in the sporty modes.
	constexpr std::array<Real, kModes> kFrom{0.62, 0.42, 0.0}, kTo{0.85, 0.62, 0.1};
	s.flaps = f(smoothStep(kFrom[m], kTo[m], std::max(car.engineRpm / spec.engine.limiterRpm, 0.9 * controls.throttle)));
	constexpr std::array<Real, kModes> kEager{0.0, 0.55, 1.0};
	s.afterfire = f(kEager[m]);
	const Real gear = car.gear == 0 ? 0.0 : (car.gear < 0 ? spec.gearbox.reverse : spec.gearbox.ratios[static_cast<std::size_t>(car.gear - 1)]);
	s.outputRpm = f(car.speed / spec.axles[1].tyre.radius * spec.gearbox.finalDrive * kRadPerSecToRpm);
	s.torque = f(clampReal(car.shaftTorque / std::max(1.0, spec.engine.fullTorque.maximum() * std::max(1.0, gear)), -1.0, 1.0));
	s.speed = f(car.speed);
	s.airSpeed = f(std::abs(car.speed));
	s.starter = f(car.starter);
	s.splash = f(std::sqrt(saturate(car.splashPower / 4.0e5)));
	for (std::size_t i = 0; i < s.wheels.size(); ++i)
	{
		const WheelTelemetry& t = car.wheels[i];
		const SurfaceProperties& ground = surfaceProperties(t.surface);
		s.wheels[i] = {f(t.slideSpeed), f(t.saturation), t.grounded ? f(t.load) : 0.0f, f(std::abs(t.contactSpeed)), f(t.brakePressure), f(saturate(ground.roughness / 0.012)), f(t.waterMm),
		               t.surface == SurfaceKind::Gravel || t.surface == SurfaceKind::Grass ? 1.0f : 0.0f};
	}
	return s;
}

SoundInput blend(const SoundInput& a, const SoundInput& b, float t)
{
	const auto m = [t](float x, float y) { return x + (y - x) * t; };
	SoundInput r = b;
	r.time = a.time + (b.time - a.time) * static_cast<Real>(t);
	r.engineRpm = m(a.engineRpm, b.engineRpm);
	r.filling = m(a.filling, b.filling);
	r.boost = m(a.boost, b.boost);
	r.burn = m(a.burn, b.burn);
	r.throttle = m(a.throttle, b.throttle);
	r.flaps = m(a.flaps, b.flaps);
	r.starter = m(a.starter, b.starter);
	r.outputRpm = m(a.outputRpm, b.outputRpm);
	r.torque = m(a.torque, b.torque);
	r.speed = m(a.speed, b.speed);
	r.airSpeed = m(a.airSpeed, b.airSpeed);
	r.splash = m(a.splash, b.splash);
	for (std::size_t i = 0; i < r.wheels.size(); ++i)
	{
		const SoundWheel &x = a.wheels[i], &y = b.wheels[i];
		SoundWheel& w = r.wheels[i];
		w.slideSpeed = m(x.slideSpeed, y.slideSpeed);
		w.saturation = m(x.saturation, y.saturation);
		w.load = m(x.load, y.load);
		w.rollingSpeed = m(x.rollingSpeed, y.rollingSpeed);
		w.brake = m(x.brake, y.brake);
		w.roughness = m(x.roughness, y.roughness);
		w.waterMm = m(x.waterMm, y.waterMm);
		w.loose = m(x.loose, y.loose);
	}
	return r;
}

const SoundInput& SoundFeed::advance(Real seconds)
{
	const Real before = count ? back(0).time : 0.0;
	const bool first = count == 0;
	queue.drain([this](const SoundInput& input) {
		// Time that jumps back or far ahead means another run: start afresh.
		if (count && (input.time <= back(0).time || input.time > back(0).time + 1.0)) { count = 0; }
		kept[count++ % kKept] = input;
	});
	if (count == 0) return now;
	const Real newest = back(0).time;
	// Far enough behind the newest snapshot to live through the longest wait between two bursts, forgotten slowly.
	const Real burst = first ? 0.0 : std::max(0.0, newest - before);
	wantedLatency = clampReal(std::max(wantedLatency - 0.004 * seconds, 1.4 * burst + 1.5 * seconds), 0.012, 0.12);
	const Real wanted = newest - wantedLatency;
	const Real error = wanted - playing;
	if (first || std::abs(error) > 0.25) { playing = wanted; rate = 1.0; }
	else
	{
		// Slow motion or a slow frame: the playing point changes pace, it never jumps.
		rate = clampReal(rate + 1.2 * error * seconds, 0.0, 1.5);
		playing += seconds * clampReal(rate + 1.6 * error, 0.0, 2.0);
	}
	playing = std::min(playing, newest);

	const unsigned oldest = std::min(count, kKept) - 1;
	if (oldest == 0) { now = back(0); return now; }
	unsigned age = 1;
	while (age < oldest && back(age).time > playing) ++age;
	const SoundInput &a = back(age), &b = back(age - 1);
	now = blend(a, b, static_cast<float>(saturate((playing - a.time) / std::max(1e-6, b.time - a.time))));
	return now;
}

namespace
{
struct Angle { float cosine, alpha; };
Angle angleFor(float hertz, float q, float rate)
{
	const float w = 6.2831853f * std::min(hertz, 0.45f * rate) / rate;
	return {std::cos(w), std::sin(w) / (2.0f * q)};
}
} // namespace

void Biquad::lowPass(float hertz, float q, float rate)
{
	const Angle w = angleFor(hertz, q, rate);
	const float n = 1.0f / (1.0f + w.alpha);
	b1 = (1.0f - w.cosine) * n;
	b0 = b2 = 0.5f * b1;
	a1 = -2.0f * w.cosine * n;
	a2 = (1.0f - w.alpha) * n;
}

void Biquad::highPass(float hertz, float q, float rate)
{
	const Angle w = angleFor(hertz, q, rate);
	const float n = 1.0f / (1.0f + w.alpha);
	b1 = -(1.0f + w.cosine) * n;
	b0 = b2 = -0.5f * b1;
	a1 = -2.0f * w.cosine * n;
	a2 = (1.0f - w.alpha) * n;
}

void Biquad::bandPass(float hertz, float q, float rate)
{
	const Angle w = angleFor(hertz, q, rate);
	const float n = 1.0f / (1.0f + w.alpha);
	b0 = w.alpha * n;
	b1 = 0.0f;
	b2 = -b0;
	a1 = -2.0f * w.cosine * n;
	a2 = (1.0f - w.alpha) * n;
}

void Biquad::peak(float hertz, float q, float decibels, float rate)
{
	const Angle w = angleFor(hertz, q, rate);
	const float gain = std::pow(10.0f, decibels / 40.0f), n = 1.0f / (1.0f + w.alpha / gain);
	b0 = (1.0f + w.alpha * gain) * n;
	b1 = a1 = -2.0f * w.cosine * n;
	b2 = (1.0f - w.alpha * gain) * n;
	a2 = (1.0f - w.alpha / gain) * n;
}

void Biquad::highShelf(float hertz, float decibels, float rate)
{
	const Angle w = angleFor(hertz, 0.7071f, rate);
	const float g = std::pow(10.0f, decibels / 40.0f), r = 2.0f * std::sqrt(g) * w.alpha, c = w.cosine;
	const float n = 1.0f / ((g + 1.0f) - (g - 1.0f) * c + r);
	b0 = g * ((g + 1.0f) + (g - 1.0f) * c + r) * n;
	b1 = -2.0f * g * ((g - 1.0f) + (g + 1.0f) * c) * n;
	b2 = g * ((g + 1.0f) + (g - 1.0f) * c - r) * n;
	a1 = 2.0f * ((g - 1.0f) - (g + 1.0f) * c) * n;
	a2 = ((g + 1.0f) - (g - 1.0f) * c - r) * n;
}
} // namespace corniche
