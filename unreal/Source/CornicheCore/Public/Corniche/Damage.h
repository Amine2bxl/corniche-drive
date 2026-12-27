// Dents. Each impact becomes a few numbers (where, which way, how deep, how wide) that the body material turns into displaced metal; nothing is baked, nothing is allocated.
#pragma once

#include "Corniche/Math.h"

namespace corniche
{
struct Dent
{
	Vec3 point{};                    // car axes, metres
	Vec3 direction{};                // unit, into the body
	Real depth = 0.0;                // metres
	Real radius = 0.0;               // metres
};

class CORNICHECORE_API DamageModel
{
public:
	static constexpr std::size_t kDents = 12;

	void reset() { count = 0; total = 0.0; revision = 0; }
	/**
	 * `impulse` in N s, `mass` in kg. Below a few km/h the bumper absorbs everything. Close impacts deepen the same dent instead of using a new one.
	 * Returns true when something changed.
	 */
	bool impact(const Vec3& point, const Vec3& direction, Real impulse, Real mass);
	/** How far a point of the skin moves, metres. The material does the same sum. */
	Vec3 displacement(const Vec3& point) const;

	std::size_t size() const { return count; }
	const Dent& dent(std::size_t i) const { return dents[i]; }
	/** 0 = new, 1 = wreck. */
	Real severity() const { return saturate(total / 0.9); }
	unsigned version() const { return revision; }

private:
	std::array<Dent, kDents> dents{};
	std::size_t count = 0;
	Real total = 0.0;
	unsigned revision = 0;
};
} // namespace corniche
