// What a wheel can roll on. The host (Unreal physical materials, or a test track) says which surface is under each wheel and how much water lies on it.
#pragma once

#include "Corniche/Math.h"

namespace corniche
{
enum class SurfaceKind : unsigned char
{
	Asphalt,
	WornAsphalt,
	Concrete,
	RoadPaint,
	Paving,
	Kerb,
	Metal,
	Gravel,
	Grass,
	Count
};

struct SurfaceProperties
{
	/** Friction relative to dry asphalt in good condition. */
	Real grip = 1.0;
	/** Friction kept once the surface is soaked, before aquaplaning, for a road tyre. */
	Real wetShare = 0.76;
	/** Slip stiffness relative to asphalt: loose ground needs far more slip for the same force. */
	Real stiffness = 1.0;
	/** Rolling resistance added to the tyre's own, as a share of the load. */
	Real drag = 0.0;
	/** Height of the unevenness, metres RMS for wavelengths between 0.1 m and 5 m. */
	Real roughness = 0.0015;
};

inline constexpr std::array<SurfaceProperties, static_cast<std::size_t>(SurfaceKind::Count)> kSurfaces = {{
	/* Asphalt     */ {1.00, 0.76, 1.00, 0.000, 0.0012},
	/* WornAsphalt */ {0.94, 0.72, 0.97, 0.001, 0.0026},
	/* Concrete    */ {0.96, 0.74, 1.00, 0.000, 0.0010},
	/* RoadPaint   */ {0.82, 0.48, 1.00, 0.000, 0.0010},
	/* Paving      */ {0.84, 0.60, 0.95, 0.002, 0.0040},
	/* Kerb        */ {0.90, 0.62, 1.00, 0.000, 0.0020},
	/* Metal       */ {0.60, 0.38, 1.00, 0.000, 0.0008},
	/* Gravel      */ {0.58, 0.90, 0.32, 0.045, 0.0090},
	/* Grass       */ {0.45, 0.62, 0.30, 0.060, 0.0120},
}};

inline constexpr const SurfaceProperties& surfaceProperties(SurfaceKind kind)
{
	const auto i = static_cast<std::size_t>(kind);
	return kSurfaces[i < kSurfaces.size() ? i : 0];
}

/** Ground under one wheel, seen as a plane for the length of one physics tick. */
struct GroundSample
{
	bool hit = false;
	Vec3 point{};
	Vec3 normal{0.0, 0.0, 1.0};
	SurfaceKind surface = SurfaceKind::Asphalt;
	/** Water standing on the road, in millimetres. 0 = dry, 0.2 = damp, 1 = steady rain, 3 and more = puddle. */
	Real waterMm = 0.0;
};
} // namespace corniche
