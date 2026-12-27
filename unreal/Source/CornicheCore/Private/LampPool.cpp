#include "Corniche/LampPool.h"

namespace corniche
{
namespace
{
/** Metres that the eye goes before the whole list is read again. */
constexpr Real kStride = 8.0;
/** The light of a tunnel shows from outside up to this distance, metres. */
constexpr Real kTunnel = 300.0;
/** A shadow stays with its lamp until another one is this much nearer, metres. */
constexpr Real kLoyal = 6.0;
} // namespace

void convertLamps(const float* rows, int count, StreetLamp* out)
{
	for (int i = 0; i < count; ++i)
	{
		const float* row = rows + i * kLampStride;
		StreetLamp& lamp = out[i];
		lamp.place = {row[0], -row[2], row[1]};
		lamp.candelas = row[3];
		lamp.colour = {row[4], row[5], row[6]};
		lamp.outer = row[7];
		lamp.inner = row[8];
		lamp.reach = row[9];
		const int use = static_cast<int>(row[10] + 0.5f);
		lamp.always = (use & 1) != 0;
		lamp.real = (use & 2) != 0;
	}
}

void LampPool::setup(const StreetLamp* inLamps, int inCount)
{
	lamps = inLamps;
	count = inCount;
	slots.fill(Slot());
	aroundCount = 0;
	shownReach = 0.0;
	searched = passNeeded = false;
}

void LampPool::setBudget(const LampBudget& wanted)
{
	LampBudget next = wanted;
	next.lights = std::clamp(next.lights, 0, kMost);
	next.shadows = std::clamp(next.shadows, 0, next.lights);
	next.reach = clampReal(next.reach, 1.0, 400.0);
	if (next.reach != budget.reach) searched = false;
	budget = next;
}

void LampPool::search(const Vec3& eye, bool night)
{
	const Real far = square(budget.reach + kStride), tunnel = square(kTunnel);
	aroundCount = 0;
	passNeeded = night;
	for (int i = 0; i < count; ++i)
	{
		const StreetLamp& lamp = lamps[i];
		if (!night && !lamp.always) continue;
		const Vec3 way = lamp.place - eye;
		const Real away = dot(way, way);
		if (lamp.always && away < tunnel) passNeeded = true;
		if (lamp.real && away < far && aroundCount < kRoom) around[aroundCount++].lamp = i;
	}
	searchedAt = eye;
	searchedByNight = night;
	searched = true;
}

void LampPool::update(const Vec3& eye, Real lit)
{
	const bool night = lit > 0.0;
	if (!searched || night != searchedByNight || length(eye - searchedAt) > kStride) search(eye, night);

	for (std::size_t i = 0; i < aroundCount; ++i) around[i].distance = length(lamps[around[i].lamp].place - eye);
	// One more than there are lights: that lamp is the first that is left to the pass, and says how far real lights go.
	const std::size_t wanted = std::min(static_cast<std::size_t>(budget.lights), aroundCount), sorted = std::min(wanted + 1, aroundCount);
	const auto end = [this](std::size_t n) { return around.begin() + static_cast<std::ptrdiff_t>(n); };
	std::partial_sort(around.begin(), end(sorted), end(aroundCount), [](const Candidate& a, const Candidate& b) { return a.distance < b.distance || (a.distance == b.distance && a.lamp < b.lamp); });
	shownReach = budget.lights > 0 ? budget.reach : 0.0;
	if (aroundCount > wanted) shownReach = std::min(shownReach, around[wanted].distance);
	std::size_t chosen = 0;
	while (chosen < wanted && around[chosen].distance < shownReach) ++chosen;

	// A lamp keeps its light as long as it is one of the nearest.
	std::array<bool, kMost> has{};
	for (Slot& slot : slots)
	{
		std::size_t k = 0;
		while (k < chosen && around[k].lamp != slot.lamp) ++k;
		if (k == chosen) slot = Slot();
		else
		{
			has[k] = true;
			slot.distance = around[k].distance;
		}
	}
	std::size_t spare = 0;
	for (std::size_t k = 0; k < chosen; ++k)
	{
		if (has[k]) continue;
		while (slots[spare].lamp >= 0) ++spare;
		slots[spare].lamp = around[k].lamp;
		slots[spare].distance = around[k].distance;
	}
	for (Slot& slot : slots) slot.weight = slot.lamp >= 0 ? weight(slot.distance, shownReach) : 0.0;
	share();
}

void LampPool::share()
{
	std::array<Candidate, kMost> all{};
	std::size_t cones = 0;
	for (int i = 0; i < kMost; ++i)
	{
		const Slot& one = slots[static_cast<std::size_t>(i)];
		// What shines all around stands low, against the houses: its shadows are not worth six pictures of the street.
		if (one.lamp >= 0 && lamps[one.lamp].cone()) all[cones++] = {i, one.distance - (one.shadow ? kLoyal : 0.0)};
	}
	std::sort(all.begin(), all.begin() + static_cast<std::ptrdiff_t>(cones), [](const Candidate& a, const Candidate& b) { return a.distance < b.distance || (a.distance == b.distance && a.lamp < b.lamp); });
	for (std::size_t k = 0; k < cones; ++k) slots[static_cast<std::size_t>(all[k].lamp)].shadow = k < static_cast<std::size_t>(budget.shadows);
}
} // namespace corniche
