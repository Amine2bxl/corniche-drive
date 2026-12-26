// The road as a line that code can follow: used by the autopilot, the performance run, the map and the audio (tunnels).
// Memory belongs to the host; nothing here allocates.
#pragma once

#include "Corniche/Math.h"

namespace corniche
{
struct RoutePoint
{
	Vec3 position{};                 // centre line, metres
	Vec3 tangent{1.0, 0.0, 0.0};
	Vec3 left{0.0, 1.0, 0.0};        // in the plane of the road, cross slope included
	Real distance = 0.0;
	Real width = 8.0;
	Real curvature = 0.0;            // 1/m, positive when the road turns left
	bool tunnel = false;
};

/** Values per sample of assets/world/road.bin. */
inline constexpr int kRoadStride = 8;

/**
 * Turns the samples of the web game (float32 x, y, z, width, cross slope, -, tunnel, smoothed curvature; y up) into route points in core axes.
 * `out` holds `count` points. Returns the length of the line; closed roads include the way back to the first point.
 */
CORNICHECORE_API Real convertRoadSamples(const float* samples, int count, bool closed, RoutePoint* out);

class CORNICHECORE_API Route
{
public:
	Route() = default;
	Route(const RoutePoint* inPoints, int inCount, Real inLength, bool inClosed) : points(inPoints), count(inCount), total(inLength), loop(inClosed) {}

	bool valid() const { return points != nullptr && count > 1; }
	int size() const { return count; }
	Real length() const { return total; }
	bool closed() const { return loop; }
	const RoutePoint& sample(int index) const { return points[wrapIndex(index)]; }
	/** Point at a distance along the road, interpolated. */
	RoutePoint at(Real distance) const;

	struct Projection
	{
		int index = 0;
		Real distance = 0.0;
		Real lateral = 0.0;          // metres to the left of the centre line
		Real height = 0.0;           // metres above the road surface
	};
	/** Closest point of the road. `hint` is the index of the last answer, or -1 to look everywhere. */
	Projection project(const Vec3& p, int hint) const;

	int wrapIndex(int index) const
	{
		if (!loop) return index < 0 ? 0 : (index >= count ? count - 1 : index);
		const int r = index % count;
		return r < 0 ? r + count : r;
	}
	Real wrapDistance(Real distance) const;
	/** Signed way from one distance to another, the short way round on a closed road. */
	Real gap(Real from, Real to) const;

private:
	const RoutePoint* points = nullptr;
	int count = 0;
	Real total = 0.0;
	bool loop = true;
};
} // namespace corniche
