// Frame time statistics of a run. An average hides stutter, so the summary carries the worst one per cent, the worst one per thousand, percentiles, and every hitch with
// the place on the road where it happened: the same hitch at the same place twice is a streaming or shader problem, not bad luck.
#pragma once

#include "Corniche/Math.h"

namespace corniche
{
struct FrameSample
{
	float frameMs = 0.0f;            // time between two presented frames
	float gameMs = 0.0f, renderMs = 0.0f, gpuMs = 0.0f;
	float distance = 0.0f;           // metres along the route
	float time = 0.0f;               // seconds since the start of the run
};

struct Hitch
{
	float distance = 0.0f, time = 0.0f;
	float frameMs = 0.0f;            // of the slow frame
	float usualMs = 0.0f;            // median around it
	/** Which part was late: 'G' game thread, 'R' render thread, 'P' GPU, '?' none of them (driver, disk, another program). */
	char cause = '?';
};

struct FrameSummary
{
	int frames = 0;
	double seconds = 0.0;
	double averageFps = 0.0;
	double lowOnePercentFps = 0.0;   // average of the slowest 1 % of the frames
	double lowPointOneFps = 0.0;     // average of the slowest 0.1 %
	double medianMs = 0.0, p95Ms = 0.0, p99Ms = 0.0, worstMs = 0.0;
	double gpuMedianMs = 0.0, gpuP95Ms = 0.0, gpuP99Ms = 0.0;
	double gameMedianMs = 0.0, gameP99Ms = 0.0;
	double renderMedianMs = 0.0, renderP99Ms = 0.0;
	/** Mean change between one frame and the next, ms: what the eye reads as uneven motion. */
	double jitterMs = 0.0;
	int hitches = 0;
	double hitchMs = 0.0;            // time lost in hitches
};

class CORNICHECORE_API FrameStats
{
public:
	static constexpr int kMaxHitches = 256;

	/** The host gives the memory: `scratch` has as many values as `samples`. Neither is touched outside add() and summary(). */
	void attach(FrameSample* inSamples, float* inScratch, int inCapacity);
	void clear();
	/** Costs a few nanoseconds: safe to call in the frame that is measured. Returns false when the memory is full. */
	bool add(const FrameSample& s);
	/** Heavy: after the run. Fills the hitch list too. */
	FrameSummary summary();

	int count() const { return used; }
	const FrameSample& sample(int i) const { return samples[i]; }
	int hitchCount() const { return found; }
	const Hitch& hitch(int i) const { return hitches[static_cast<std::size_t>(i)]; }

private:
	double percentile(float FrameSample::*field, double share);

	FrameSample* samples = nullptr;
	float* scratch = nullptr;
	int capacity = 0, used = 0, found = 0;
	std::array<Hitch, kMaxHitches> hitches{};
};
} // namespace corniche
