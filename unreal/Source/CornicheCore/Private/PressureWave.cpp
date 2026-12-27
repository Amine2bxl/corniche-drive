#include "Corniche/PressureWave.h"

namespace corniche
{
float QuietWave::read(unsigned at, float delay)
{
	const auto whole = static_cast<unsigned>(delay);
	const float t = delay - static_cast<float>(whole);
	const unsigned i = at - whole;
	const float y0 = samples[(i + 1) & kMask], y1 = samples[i & kMask], y2 = samples[(i - 1) & kMask], y3 = samples[(i - 2) & kMask];
	return y1 + 0.5f * t * (y2 - y0 + t * (2.0f * y0 - 5.0f * y1 + 4.0f * y2 - y3 + t * (3.0f * (y1 - y2) + y3 - y0)));
}

void LoudWave::clear(float delay)
{
	first = 0;
	end = 1;
	queue[0] = Sample{0xFFFFFFFFu, 0.0f, delay, delay, delay - 0.5f};
	last = 0.0f;
}

void LoudWave::push(unsigned at, float value, float delay)
{
	// A simple wave travels at the speed of sound of the gas it compresses plus the speed it gives that gas: c (1 + (g + 1) / 2g p).
	Sample s;
	s.index = at;
	s.value = value;
	s.transit = delay / (1.0f + 0.873f * std::min(std::max(value, -0.38f), 3.0f));
	s.area = 0.5f * (s.transit + queue[(end - 1) & kMask].transit);
	s.arrival = s.area - 0.5f;
	while (end - first >= 2)
	{
		const Sample& before = queue[(end - 1) & kMask];
		if (s.arrival + static_cast<float>(at - before.index) > before.arrival) break;
		s.area += before.area; // overtaken: both stretches become one front
		--end;
		const auto stretch = static_cast<float>(at - queue[(end - 1) & kMask].index);
		s.arrival = s.area / stretch - 0.5f * stretch;
	}
	queue[end++ & kMask] = s;
}

float LoudWave::read(unsigned at, float)
{
	const Sample* here = &queue[first & kMask];
	float sinceFront = 1.0f;
	while (end - first >= 2)
	{
		const Sample& next = queue[(first + 1) & kMask];
		const float late = static_cast<float>(at - next.index) - next.arrival;
		if (late < 0.0f) break;
		if (next.index - here->index > 1 || next.transit + 1.0f <= here->transit) sinceFront = std::min(1.0f, late);
		++first;
		here = &next;
	}
	// Between two samples that follow each other, a straight line.
	const float late = static_cast<float>(at - here->index) - here->transit;
	const Sample& other = queue[(late < 0.0f ? first - 1 : first + 1) & kMask];
	float value = here->value;
	if ((late < 0.0f || end - first >= 2) && (late < 0.0f ? here->index - other.index : other.index - here->index) == 1u)
	{
		const float lateOther = static_cast<float>(static_cast<int>(at - other.index)) - other.transit, apart = late < 0.0f ? lateOther - late : late - lateOther;
		if (apart > 1e-3f) value += (other.value - value) * std::min(1.0f, std::abs(late) / apart);
	}
	// A front that arrived since the last sample counts for the share of the sample it covers, which keeps it from crackling.
	value = last + (value - last) * (sinceFront < 1.0f ? sinceFront : 1.0f);
	last = value;
	return value;
}
} // namespace corniche
