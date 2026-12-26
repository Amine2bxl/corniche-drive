// Small double-precision maths used by the simulation core. No engine type in here: the same files build inside Unreal and in the plain test programme.
// Axes: ISO 8855, right-handed, SI units. x forward, y left, z up.
#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <initializer_list>

#ifdef CORNICHECORE_API
// Unreal defines the macro as DLLEXPORT or DLLIMPORT, and those in this header.
#include "HAL/Platform.h"
#else
#define CORNICHECORE_API
#endif

namespace corniche
{
using Real = double;

inline constexpr Real kPi = 3.14159265358979323846;
inline constexpr Real kTwoPi = 2.0 * kPi;
inline constexpr Real kGravity = 9.80665;
inline constexpr Real kRadPerSecToRpm = 60.0 / kTwoPi;
inline constexpr Real kDeg = kPi / 180.0;

inline constexpr Real clampReal(Real v, Real lo, Real hi) { return v < lo ? lo : (v > hi ? hi : v); }
inline constexpr Real saturate(Real v) { return clampReal(v, 0.0, 1.0); }
inline constexpr Real mix(Real a, Real b, Real t) { return a + (b - a) * t; }
inline constexpr Real square(Real v) { return v * v; }
inline constexpr Real signOf(Real v) { return v > 0.0 ? 1.0 : (v < 0.0 ? -1.0 : 0.0); }

/** Smooth step from 0 at `a` to 1 at `b`. */
inline constexpr Real smoothStep(Real a, Real b, Real v)
{
	const Real t = saturate((v - a) / (b - a));
	return t * t * (3.0 - 2.0 * t);
}

/** Moves `v` towards `target` by at most `maxDelta`. */
inline constexpr Real approach(Real v, Real target, Real maxDelta) { return v + clampReal(target - v, -maxDelta, maxDelta); }

/** Share of the way covered in `dt` by a first-order lag of time constant `tau`. Exact, so the result does not depend on the step. */
inline Real lagFactor(Real dt, Real tau) { return tau <= 0.0 ? 1.0 : 1.0 - std::exp(-dt / tau); }

struct Vec3
{
	Real x = 0.0, y = 0.0, z = 0.0;

	constexpr Vec3() = default;
	constexpr Vec3(Real inX, Real inY, Real inZ) : x(inX), y(inY), z(inZ) {}

	constexpr Vec3 operator+(const Vec3& o) const { return {x + o.x, y + o.y, z + o.z}; }
	constexpr Vec3 operator-(const Vec3& o) const { return {x - o.x, y - o.y, z - o.z}; }
	constexpr Vec3 operator-() const { return {-x, -y, -z}; }
	constexpr Vec3 operator*(Real s) const { return {x * s, y * s, z * s}; }
	constexpr Vec3 operator/(Real s) const { return {x / s, y / s, z / s}; }
	constexpr Vec3& operator+=(const Vec3& o) { x += o.x; y += o.y; z += o.z; return *this; }
	constexpr Vec3& operator-=(const Vec3& o) { x -= o.x; y -= o.y; z -= o.z; return *this; }
	constexpr Vec3& operator*=(Real s) { x *= s; y *= s; z *= s; return *this; }
};

inline constexpr Vec3 operator*(Real s, const Vec3& v) { return v * s; }
inline constexpr Real dot(const Vec3& a, const Vec3& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline constexpr Vec3 cross(const Vec3& a, const Vec3& b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline Real length(const Vec3& v) { return std::sqrt(dot(v, v)); }
inline Vec3 normalized(const Vec3& v, const Vec3& fallback = {0.0, 0.0, 1.0})
{
	const Real l = length(v);
	return l > 1e-12 ? v / l : fallback;
}
inline bool isFinite(const Vec3& v) { return std::isfinite(v.x) && std::isfinite(v.y) && std::isfinite(v.z); }

/** Unit quaternion, body to world. */
struct Quat
{
	Real w = 1.0, x = 0.0, y = 0.0, z = 0.0;

	constexpr Quat() = default;
	constexpr Quat(Real inW, Real inX, Real inY, Real inZ) : w(inW), x(inX), y(inY), z(inZ) {}

	static Quat fromAxisAngle(const Vec3& axis, Real angle)
	{
		const Vec3 n = normalized(axis);
		const Real s = std::sin(0.5 * angle);
		return {std::cos(0.5 * angle), n.x * s, n.y * s, n.z * s};
	}
	/** Yaw about z, then pitch about y, then roll about x. Positive pitch lowers the nose (right-handed about y left). */
	static Quat fromYawPitchRoll(Real yaw, Real pitch, Real roll)
	{
		return fromAxisAngle({0, 0, 1}, yaw) * fromAxisAngle({0, 1, 0}, pitch) * fromAxisAngle({1, 0, 0}, roll);
	}

	constexpr Quat operator*(const Quat& o) const
	{
		return {w * o.w - x * o.x - y * o.y - z * o.z,
		        w * o.x + x * o.w + y * o.z - z * o.y,
		        w * o.y - x * o.z + y * o.w + z * o.x,
		        w * o.z + x * o.y - y * o.x + z * o.w};
	}
	constexpr Quat conjugate() const { return {w, -x, -y, -z}; }
	Quat normalizedQuat() const
	{
		const Real l = std::sqrt(w * w + x * x + y * y + z * z);
		return l > 1e-12 ? Quat{w / l, x / l, y / l, z / l} : Quat{};
	}
	constexpr Vec3 rotate(const Vec3& v) const
	{
		const Vec3 u{x, y, z};
		const Vec3 t = 2.0 * cross(u, v);
		return v + w * t + cross(u, t);
	}
	constexpr Vec3 unrotate(const Vec3& v) const { return conjugate().rotate(v); }

	/** Integrates a world-frame angular velocity over `dt`. Exact for a constant velocity. */
	Quat integrated(const Vec3& omegaWorld, Real dt) const
	{
		const Real rate = length(omegaWorld);
		if (rate * dt < 1e-12) return *this;
		return (fromAxisAngle(omegaWorld / rate, rate * dt) * *this).normalizedQuat();
	}

	Real yaw() const { return std::atan2(2.0 * (w * z + x * y), 1.0 - 2.0 * (y * y + z * z)); }
	Real pitch() const { return std::asin(clampReal(2.0 * (w * y - z * x), -1.0, 1.0)); }
	Real roll() const { return std::atan2(2.0 * (w * x + y * z), 1.0 - 2.0 * (x * x + y * y)); }
};

/** Piecewise linear table, constant beyond both ends. Points are given in increasing x. */
template <std::size_t Capacity>
class Table
{
public:
	constexpr Table() = default;
	constexpr Table(std::initializer_list<std::array<Real, 2>> points)
	{
		for (const auto& p : points)
			if (count < Capacity) { xs[count] = p[0]; ys[count] = p[1]; ++count; }
	}
	constexpr Real at(Real v) const
	{
		if (count == 0) return 0.0;
		if (v <= xs[0]) return ys[0];
		for (std::size_t i = 1; i < count; ++i)
			if (v <= xs[i]) return mix(ys[i - 1], ys[i], (v - xs[i - 1]) / (xs[i] - xs[i - 1]));
		return ys[count - 1];
	}
	constexpr Real maximum() const
	{
		Real best = count ? ys[0] : 0.0;
		for (std::size_t i = 1; i < count; ++i) best = std::max(best, ys[i]);
		return best;
	}
	constexpr void scale(Real factor)
	{
		for (std::size_t i = 0; i < count; ++i) ys[i] *= factor;
	}
	constexpr std::size_t size() const { return count; }

private:
	std::array<Real, Capacity> xs{};
	std::array<Real, Capacity> ys{};
	std::size_t count = 0;
};
} // namespace corniche
