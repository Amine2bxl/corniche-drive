// Pressure waves on their way through a pipe, one direction of travel. Pressures in atmospheres above the mean, times in samples.
#pragma once

#include "Corniche/Math.h"

#include <array>

namespace corniche
{
/** Quiet waves keep their shape. */
struct CORNICHECORE_API QuietWave
{
	// One declaration each: MSVC refuses a second static member in the same one when the class is exported.
	static constexpr unsigned kLine = 512; // longest delay a pipe can hold
	static constexpr unsigned kMask = kLine - 1;
	std::array<float, kLine> samples{};

	void push(unsigned at, float value, float) { samples[at & kMask] = value; }
	float read(unsigned at, float delay);
};

/**
 * Waves strong enough to change their own speed. A crest gains on the trough ahead of it until the front stands upright; from then on the front moves at the mean speed of what
 * lies before and behind it, and eats both. Samples wait in a queue in the order in which they arrive. One that is overtaken leaves the queue and hands its area to the front,
 * the rule of equal areas of shock waves. So the pipe makes harmonics but never energy, and stays stable at any strength.
 */
struct CORNICHECORE_API LoudWave
{
	static constexpr unsigned kLine = 512;
	static constexpr unsigned kMask = kLine - 1;
	struct Sample
	{
		unsigned index = 0;      // when it entered the pipe
		float value = 0.0f;
		float transit = 0.0f;    // time it needs on its own
		float area = 0.0f;       // sum of the transit times since the sample before it in the queue
		float arrival = 0.0f;    // of the stretch between the two, counted from `index`
	};
	std::array<Sample, kLine> queue{};
	unsigned first = 0, end = 0;     // [first, end[
	float last = 0.0f;

	void clear(float delay);
	void push(unsigned at, float value, float delay);
	float read(unsigned at, float delay);
};
} // namespace corniche
