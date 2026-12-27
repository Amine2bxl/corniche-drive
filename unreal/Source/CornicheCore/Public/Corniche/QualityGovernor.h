// Keeps the frame time steady on hardware we do not know. Two hands: the render resolution moves in small, quick, invisible steps; quality levels move rarely,
// one at a time, and never back and forth. Video memory counts as much as GPU time: a card that runs out of memory stutters whatever its speed.
#pragma once

#include "Corniche/Math.h"

namespace corniche
{
/** Pictures that follow the screen: every one stays the same number of refreshes. */
struct Pacing
{
	int refreshes = 1;               // of the screen for one picture
	Real fps = 60.0;
};
/** The slowest regular pace that still gives the wanted number of pictures: 72 per second for 60 wanted on a 144 Hz screen, because 60 would last sometimes two refreshes and sometimes three. */
CORNICHECORE_API Pacing paceFor(Real screenHertz, Real wantedFps);

struct GovernorSettings
{
	Real targetMs = 16.667;
	Real minScale = 0.50, maxScale = 0.67; // render resolution over output resolution, per axis
	int levels = 5;                  // quality levels, 0 = lightest
	int maxLevel = 4;                // highest level the chosen profile allows
	/** Share of the target the GPU should use: the rest absorbs what the next bend brings. */
	Real headroom = 0.90;
	/** Video memory share above which the governor asks for less, and below which it may ask for more. */
	Real memoryHigh = 0.94, memoryLow = 0.86;
};

struct GovernorSample
{
	Real gpuMs = 0.0;
	Real cpuMs = 0.0;                // longest of game and render threads
	Real memoryShare = 0.0;          // video memory used over budget
	/** False while a change of level would be seen or felt: a hard corner, a camera cut already done, a loading screen. */
	bool calm = true;
	/** Resolution in use when the host moves it by itself, as Unreal does. Zero leaves it to the governor. */
	Real scale = 0.0;
};

class CORNICHECORE_API QualityGovernor
{
public:
	void setup(const GovernorSettings& inSettings, int startLevel);
	/** Once per frame. Returns true when the level changed: the host applies the new level. The scale can be read every frame. */
	bool update(const GovernorSample& sample, Real dt);

	Real scale() const { return currentScale; }
	int level() const { return currentLevel; }
	Real filteredGpuMs() const { return filtered; }
	/** True when the processor, not the graphics card, holds the frame rate back: a lower resolution would change nothing. */
	bool processorBound() const { return cpuBound; }

private:
	GovernorSettings settings;
	Real currentScale = 0.67;
	int currentLevel = 4;
	std::array<Real, 5> recent{};
	std::size_t next = 0;
	Real filtered = 0.0, filteredCpu = 0.0;
	Real sinceScale = 0.0, sinceLevel = 0.0;
	Real tooSlow = 0.0, tooFast = 0.0, memoryTight = 0.0;
	std::array<Real, 8> penalty{};   // seconds during which a level that proved too heavy is not tried again
	std::array<Real, 8> penaltyLength{};
	bool raisedLast = false;
	bool cpuBound = false;
};
} // namespace corniche
