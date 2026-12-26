// Conversion between the core (metres, x forward, y left, z up, right-handed) and Unreal (centimetres, x forward, y right, z up, left-handed).
// Plain numbers only: the Unreal module copies them into its own types. Tests/Core checks that rotating then converting equals converting then rotating.
#pragma once

#include "Corniche/Math.h"

namespace corniche::frames
{
inline constexpr Real kMetresToUnreal = 100.0;

/** Position or velocity: metres to centimetres, y mirrored. The same formula converts back with `fromUnrealPoint`. */
inline constexpr Vec3 toUnrealPoint(const Vec3& v) { return {v.x * kMetresToUnreal, -v.y * kMetresToUnreal, v.z * kMetresToUnreal}; }
inline constexpr Vec3 fromUnrealPoint(const Vec3& v) { return {v.x / kMetresToUnreal, -v.y / kMetresToUnreal, v.z / kMetresToUnreal}; }

/** Direction without unit. */
inline constexpr Vec3 mirrorDirection(const Vec3& v) { return {v.x, -v.y, v.z}; }

/** Angular velocity (rad/s) is a pseudo-vector: mirroring y flips the two other components. Unreal's physics thread uses rad/s too. */
inline constexpr Vec3 mirrorAngular(const Vec3& v) { return {-v.x, v.y, -v.z}; }

/** Rotation. Its own inverse. */
inline constexpr Quat mirrorRotation(const Quat& q) { return {q.w, -q.x, q.y, -q.z}; }

/** Newtons to Unreal force (kg cm/s²). */
inline constexpr Vec3 toUnrealForce(const Vec3& f) { return {f.x * 100.0, -f.y * 100.0, f.z * 100.0}; }

/** Newton metres to Unreal torque (kg cm²/s²), pseudo-vector. */
inline constexpr Vec3 toUnrealTorque(const Vec3& t) { return {-t.x * 1.0e4, t.y * 1.0e4, -t.z * 1.0e4}; }
} // namespace corniche::frames
