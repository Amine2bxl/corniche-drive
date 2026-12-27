#include "Corniche/Route.h"

namespace corniche
{
Real convertRoadSamples(const float* samples, int count, bool closed, RoutePoint* out)
{
	// Web axes: y up, right-handed. Core axes: z up, right-handed. (x, y, z) becomes (x, -z, y).
	const auto position = [&](int i) { const float* s = samples + static_cast<std::ptrdiff_t>(i) * kRoadStride; return Vec3{static_cast<Real>(s[0]), -static_cast<Real>(s[2]), static_cast<Real>(s[1])}; };
	const auto wrap = [&](int i) { return closed ? (i % count + count) % count : std::clamp(i, 0, count - 1); };
	Real distance = 0.0;
	for (int i = 0; i < count; ++i)
	{
		const float* s = samples + static_cast<std::ptrdiff_t>(i) * kRoadStride;
		RoutePoint& p = out[i];
		p.position = position(i);
		p.tangent = normalized(position(wrap(i + 1)) - position(wrap(i - 1)), {1, 0, 0});
		const Vec3 flatLeft = normalized(cross({0, 0, 1}, p.tangent), {0, 1, 0});
		// Cross slope: height gained per metre towards the left, which leans the road into its bends.
		p.left = normalized(flatLeft + Vec3{0, 0, static_cast<Real>(s[4])});
		p.width = static_cast<Real>(s[3]);
		p.tunnel = s[6] == 1.0f;
		p.distance = distance;
		if (i + 1 < count) distance += length(position(i + 1) - p.position);
	}
	if (closed && count > 1) distance += length(position(0) - position(count - 1));
	// The curvature stored in the file is smoothed for the look of the road; this one is what the line really does, averaged over about 12 m.
	constexpr int kReach = 3;
	for (int i = 0; i < count; ++i)
	{
		const Vec3 a = out[wrap(i - kReach)].tangent, b = out[wrap(i + kReach)].tangent;
		const Real run = length(out[wrap(i + kReach)].position - out[i].position) + length(out[i].position - out[wrap(i - kReach)].position);
		out[i].curvature = run > 1e-6 ? std::atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y) / run : 0.0;
	}
	return distance;
}

Real Route::wrapDistance(Real distance) const
{
	if (!loop) return clampReal(distance, 0.0, total);
	const Real r = std::fmod(distance, total);
	return r < 0.0 ? r + total : r;
}

Real Route::gap(Real from, Real to) const
{
	Real d = to - from;
	if (!loop) return d;
	d = std::fmod(d, total);
	if (d > 0.5 * total) d -= total;
	if (d < -0.5 * total) d += total;
	return d;
}

RoutePoint Route::at(Real distance) const
{
	const Real d = wrapDistance(distance);
	// Samples are evenly spaced within a few per cent: start from the guess, then walk.
	int i = std::clamp(static_cast<int>(d / total * count), 0, count - 1);
	while (i > 0 && points[i].distance > d) --i;
	while (i + 1 < count && points[i + 1].distance <= d) ++i;
	const RoutePoint& a = points[i];
	if (!loop && i + 1 >= count) return a;
	const RoutePoint& b = points[wrapIndex(i + 1)];
	const Real end = i + 1 < count ? b.distance : total;
	const Real t = end > a.distance ? saturate((d - a.distance) / (end - a.distance)) : 0.0;
	RoutePoint r;
	r.position = a.position + (b.position - a.position) * t;
	r.tangent = normalized(a.tangent + (b.tangent - a.tangent) * t, a.tangent);
	r.left = normalized(a.left + (b.left - a.left) * t, a.left);
	r.distance = d;
	r.width = mix(a.width, b.width, t);
	r.curvature = mix(a.curvature, b.curvature, t);
	r.tunnel = a.tunnel;
	return r;
}

Route::Projection Route::project(const Vec3& p, int hint) const
{
	Projection r;
	if (!valid()) return r;
	const auto distanceTo = [&](int i) { const Vec3 d = points[i].position - p; return dot(d, d); };
	int best = hint < 0 ? 0 : wrapIndex(hint);
	Real bestDistance = distanceTo(best);
	if (hint < 0)
	{
		for (int i = 1; i < count; ++i)
			if (const Real d = distanceTo(i); d < bestDistance) { bestDistance = d; best = i; }
	}
	else
	{
		// Walk downhill from the last answer; the window is wide enough for a hairpin passed at full speed.
		for (int j = -12; j <= 12; ++j)
		{
			const int i = wrapIndex(hint + j);
			if (const Real d = distanceTo(i); d < bestDistance) { bestDistance = d; best = i; }
		}
	}
	const RoutePoint& c = points[best];
	const Real along = dot(p - c.position, c.tangent);
	r.index = best;
	r.distance = wrapDistance(c.distance + along);
	const RoutePoint here = at(r.distance);
	const Vec3 offset = p - here.position;
	r.lateral = dot(offset, here.left);
	r.height = dot(offset, normalized(cross(here.tangent, here.left)));
	return r;
}

Route::Shelter Route::shelter(const Vec3& place, const Projection& nearest, Real reach) const
{
	Shelter r;
	if (!valid()) return r;
	// Above the vault or beside the walls there is sky, even where the road below has none.
	const bool within = std::abs(nearest.lateral) < 9.0 && nearest.height > -3.0 && nearest.height < 7.0;
	const bool inside = points[nearest.index].tunnel;
	r.covered = within && inside;
	if (!within) return r;
	Real best = reach;
	for (int way = -1; way <= 1; way += 2)
	{
		for (int step = 1; step < count; ++step)
		{
			const RoutePoint& before = points[wrapIndex(nearest.index + way * (step - 1))];
			const RoutePoint& here = points[wrapIndex(nearest.index + way * step)];
			if (corniche::length(here.position - place) > reach + 12.0) break;
			if (here.tunnel == inside) continue;
			// The flag of a sample holds until the next one.
			const RoutePoint& mouth = way > 0 ? here : before;
			const Vec3 outwards = mouth.tangent * (here.tunnel ? -static_cast<Real>(way) : static_cast<Real>(way));
			const Real far = std::abs(dot(place - mouth.position, outwards));
			if (far < best)
			{
				best = far;
				r.mouth = true;
				r.point = mouth.position;
				r.outwards = outwards;
			}
			break;
		}
	}
	if (r.mouth) r.covered = dot(place - r.point, r.outwards) < 0.0;
	return r;
}
} // namespace corniche
