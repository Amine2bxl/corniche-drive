#include "Corniche/Damage.h"

namespace corniche
{
bool DamageModel::impact(const Vec3& point, const Vec3& direction, Real impulse, Real mass)
{
	if (!(impulse > 0.0) || !(mass > 0.0) || !isFinite(point) || !isFinite(direction)) return false;
	const Real speed = impulse / mass; // change of speed, m/s
	constexpr Real kElastic = 1.1;     // m/s that bumpers and panels give back
	if (speed <= kElastic) return false;
	// Crush depth grows with speed: about 25 cm for 30 km/h into a wall, spread over a wider area as it deepens.
	const Real depth = std::min(0.34, 0.034 * (speed - kElastic));
	const Real radius = clampReal(0.16 + 1.5 * depth, 0.16, 0.70);
	total += depth;
	++revision;

	std::size_t slot = kDents;
	Real nearest = 1e9;
	for (std::size_t i = 0; i < count; ++i)
	{
		const Real d = length(dents[i].point - point);
		if (d < nearest) { nearest = d; slot = i; }
	}
	if (slot < count && (nearest < 0.55 * dents[slot].radius || count == kDents))
	{
		Dent& d = dents[slot];
		d.direction = normalized(d.direction * d.depth + normalized(direction) * depth, d.direction);
		d.depth = std::min(0.38, d.depth + 0.55 * depth);
		d.radius = std::max(d.radius, radius);
		return true;
	}
	dents[count++] = {point, normalized(direction, {-1, 0, 0}), depth, radius};
	return true;
}

Vec3 DamageModel::displacement(const Vec3& point) const
{
	Vec3 sum{};
	for (std::size_t i = 0; i < count; ++i)
	{
		const Dent& d = dents[i];
		const Real r = length(point - d.point) / d.radius;
		if (r >= 1.0) continue;
		const Real fall = square(1.0 - r * r);
		sum += d.direction * (d.depth * fall);
	}
	const Real most = length(sum);
	return most > 0.40 ? sum * (0.40 / most) : sum;
}
} // namespace corniche
