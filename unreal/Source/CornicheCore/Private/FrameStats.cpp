#include "Corniche/FrameStats.h"

namespace corniche
{
void FrameStats::attach(FrameSample* inSamples, float* inScratch, int inCapacity)
{
	samples = inSamples;
	scratch = inScratch;
	capacity = inCapacity;
	clear();
}

void FrameStats::clear() { used = found = 0; }

bool FrameStats::add(const FrameSample& s)
{
	if (used >= capacity) return false;
	samples[used++] = s;
	return true;
}

double FrameStats::percentile(float FrameSample::*field, double share)
{
	if (used == 0) return 0.0;
	for (int i = 0; i < used; ++i) scratch[i] = samples[i].*field;
	const int k = std::clamp(static_cast<int>(std::ceil(share * used)) - 1, 0, used - 1);
	std::nth_element(scratch, scratch + k, scratch + used);
	return static_cast<double>(scratch[k]);
}

FrameSummary FrameStats::summary()
{
	FrameSummary r;
	found = 0;
	r.frames = used;
	if (used == 0) return r;

	double total = 0.0, change = 0.0;
	for (int i = 0; i < used; ++i)
	{
		total += static_cast<double>(samples[i].frameMs);
		if (i > 0) change += std::abs(static_cast<double>(samples[i].frameMs) - static_cast<double>(samples[i - 1].frameMs));
	}
	r.seconds = total / 1000.0;
	r.averageFps = total > 0.0 ? 1000.0 * used / total : 0.0;
	r.jitterMs = used > 1 ? change / (used - 1) : 0.0;

	r.medianMs = percentile(&FrameSample::frameMs, 0.50);
	r.p95Ms = percentile(&FrameSample::frameMs, 0.95);
	r.p99Ms = percentile(&FrameSample::frameMs, 0.99);
	r.gpuMedianMs = percentile(&FrameSample::gpuMs, 0.50);
	r.gpuP95Ms = percentile(&FrameSample::gpuMs, 0.95);
	r.gpuP99Ms = percentile(&FrameSample::gpuMs, 0.99);
	r.gameMedianMs = percentile(&FrameSample::gameMs, 0.50);
	r.gameP99Ms = percentile(&FrameSample::gameMs, 0.99);
	r.renderMedianMs = percentile(&FrameSample::renderMs, 0.50);
	r.renderP99Ms = percentile(&FrameSample::renderMs, 0.99);

	// Slowest frames first, for the lows and the worst frame.
	for (int i = 0; i < used; ++i) scratch[i] = samples[i].frameMs;
	const int one = std::max(1, static_cast<int>(std::ceil(used * 0.01))), tenth = std::max(1, static_cast<int>(std::ceil(used * 0.001)));
	std::partial_sort(scratch, scratch + one, scratch + used, [](float a, float b) { return a > b; });
	const auto low = [&](int n) { double sum = 0.0; for (int i = 0; i < n; ++i) sum += static_cast<double>(scratch[i]); return 1000.0 * n / std::max(1e-9, sum); };
	r.worstMs = static_cast<double>(scratch[0]);
	r.lowOnePercentFps = low(one);
	r.lowPointOneFps = low(tenth);

	// A hitch is a frame far above the usual time around it: the scene getting heavier is not one.
	constexpr int kAround = 45;
	std::array<float, 2 * kAround + 1> window{};
	for (int i = 0; i < used; ++i)
	{
		const float ms = samples[i].frameMs;
		if (static_cast<double>(ms) < r.medianMs * 1.25) continue; // cheap test before the local median
		const int from = std::max(0, i - kAround), to = std::min(used, i + kAround + 1), n = to - from;
		const auto usual = [&](float FrameSample::*field) {
			for (int j = 0; j < n; ++j) window[static_cast<std::size_t>(j)] = samples[from + j].*field;
			std::nth_element(window.begin(), window.begin() + n / 2, window.begin() + n);
			return window[static_cast<std::size_t>(n / 2)];
		};
		const float typical = usual(&FrameSample::frameMs);
		if (ms < typical * 1.5f || ms < typical + 4.0f) continue;
		++r.hitches;
		r.hitchMs += static_cast<double>(ms - typical);
		if (found >= kMaxHitches) continue;
		Hitch h;
		h.distance = samples[i].distance;
		h.time = samples[i].time;
		h.frameMs = ms;
		h.usualMs = typical;
		// The part that grew the most, if its growth explains at least half of the delay.
		const float game = samples[i].gameMs - usual(&FrameSample::gameMs), render = samples[i].renderMs - usual(&FrameSample::renderMs), gpu = samples[i].gpuMs - usual(&FrameSample::gpuMs);
		const float most = std::max(game, std::max(render, gpu));
		if (most > 0.5f * (ms - typical)) h.cause = most == game ? 'G' : (most == render ? 'R' : 'P');
		hitches[static_cast<std::size_t>(found++)] = h;
	}
	return r;
}
} // namespace corniche
