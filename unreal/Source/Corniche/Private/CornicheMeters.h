// What the machine is doing: frame times and memory, read the same way by the dashboard, the governor and the measured runs.
#pragma once

#include "CoreMinimal.h"
#include "Corniche/FrameStats.h"

namespace CornicheMeters
{
/** Times of the last finished frame, milliseconds. Costs nothing. */
corniche::FrameSample Frame();

struct FMemory
{
	/** Bytes of video memory this program uses, and may use before Windows takes some away. */
	uint64 Video = 0, VideoBudget = 0;
	/** Bytes of ordinary memory of this program. */
	uint64 Physical = 0;
	double VideoShare() const { return VideoBudget > 0 ? static_cast<double>(Video) / static_cast<double>(VideoBudget) : 0.0; }
};
/** Asks Windows: a few microseconds. Not needed at each frame. */
FMemory Memory();

/** Refresh rate of the screen, 60 when it cannot be known. */
double ScreenHertz();

/** Share of the output resolution, per axis, at which the scene is drawn now. */
double RenderScale();
} // namespace CornicheMeters
