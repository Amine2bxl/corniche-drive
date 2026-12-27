#include "Check.h"
#include "Corniche/LampPool.h"

#include <memory>
#include <vector>

using namespace corniche;

namespace
{
/** A town: lamps every 27 m on a grid, a lantern here and there, and a tunnel with lights every 8 m beside it. */
std::vector<StreetLamp> town()
{
	std::vector<StreetLamp> out;
	for (int i = -30; i <= 30; ++i)
		for (int j = -30; j <= 30; ++j)
		{
			StreetLamp one;
			one.place = {27.0 * i + 3.0 * std::sin(5.0 * j), 27.0 * j + 3.0 * std::cos(7.0 * i), 8.0};
			one.candelas = 1500.0;
			one.outer = (i + 3 * j) % 7 == 0 ? -2.0 : 0.25;
			one.inner = one.outer < -1.0 ? -2.0 : 0.77;
			one.reach = 34.0;
			one.real = true;
			out.push_back(one);
		}
	for (int k = 0; k < 40; ++k)
	{
		StreetLamp one;
		one.place = {1200.0 + 8.0 * k, 0.0, 5.0};
		one.candelas = 1800.0;
		one.outer = 0.175;
		one.inner = 0.70;
		one.reach = 20.0;
		one.always = one.real = true;
		out.push_back(one);
	}
	return out;
}

int used(const LampPool& pool)
{
	int n = 0;
	for (int i = 0; i < LampPool::kMost; ++i) n += pool.slot(i).lamp >= 0;
	return n;
}

int shadows(const LampPool& pool)
{
	int n = 0;
	for (int i = 0; i < LampPool::kMost; ++i) n += pool.slot(i).shadow;
	return n;
}
} // namespace

TEST("street lamps: at full speed through a town no light jumps, and each lamp keeps the same light")
{
	const std::vector<StreetLamp> all = town();
	auto pool = std::make_unique<LampPool>();
	pool->setup(all.data(), static_cast<int>(all.size()));
	pool->setBudget({16, 6, 70.0});
	std::vector<Real> before(all.size(), 0.0);
	std::vector<int> place(all.size(), -1);
	Real worst = 0.0, reachStep = 0.0, lastReach = -1.0;
	int moved = 0, most = 0, mostShadows = 0;
	for (Real x = -700.0; x < 700.0; x += 83.3 / 60.0) // 300 km/h, 60 pictures per second
	{
		pool->update({x, 40.0 * std::sin(0.01 * x), 1.2}, 1.0);
		std::vector<Real> now(all.size(), 0.0);
		std::vector<int> where(all.size(), -1);
		for (int i = 0; i < LampPool::kMost; ++i)
		{
			const LampPool::Slot& slot = pool->slot(i);
			if (slot.lamp < 0) continue;
			EXPECT(where[static_cast<std::size_t>(slot.lamp)] == -1); // never two lights for one lamp
			now[static_cast<std::size_t>(slot.lamp)] = slot.weight;
			where[static_cast<std::size_t>(slot.lamp)] = i;
		}
		if (lastReach >= 0.0)
		{
			reachStep = std::max(reachStep, std::fabs(pool->reach() - lastReach));
			for (std::size_t i = 0; i < all.size(); ++i)
			{
				worst = std::max(worst, std::fabs(now[i] - before[i]));
				if (where[i] >= 0 && place[i] >= 0 && where[i] != place[i]) ++moved;
			}
		}
		// What the pass leaves out is what the lights give, for every lamp of the town.
		for (std::size_t i = 0; i < all.size(); ++i)
		{
			const Real real = LampPool::weight(length(all[i].place - Vec3{x, 40.0 * std::sin(0.01 * x), 1.2}), pool->reach());
			EXPECT(std::fabs(real - now[i]) < 1e-9);
		}
		most = std::max(most, used(*pool));
		mostShadows = std::max(mostShadows, shadows(*pool));
		before = now;
		place = where;
		lastReach = pool->reach();
	}
	SHOW("largest step of a light between two pictures %.3f, of the reach %.2f m, up to %d lights and %d shadows", worst, reachStep, most, mostShadows);
	EXPECT(worst < 0.25); // even at that speed a light takes four pictures or more to come
	EXPECT(moved == 0);
	EXPECT(most <= 16 && mostShadows == 6);
	EXPECT(reachStep < 1.5);
}

TEST("street lamps: by day only tunnels are lit, and the pass sleeps far from them")
{
	const std::vector<StreetLamp> all = town();
	auto pool = std::make_unique<LampPool>();
	pool->setup(all.data(), static_cast<int>(all.size()));
	pool->setBudget({16, 6, 70.0});
	pool->update({0.0, 0.0, 1.2}, 0.0);
	EXPECT(used(*pool) == 0 && !pool->needed());
	pool->update({0.0, 0.0, 1.2}, 0.1); // dusk
	EXPECT(used(*pool) > 8 && pool->needed());
	pool->update({1000.0, 0.0, 1.2}, 0.0);
	EXPECT(used(*pool) == 0 && pool->needed()); // the tunnel shows from outside
	pool->update({1320.0, 0.0, 1.2}, 0.0);
	EXPECT(used(*pool) > 8);
	for (int i = 0; i < LampPool::kMost; ++i) EXPECT(pool->slot(i).lamp < 0 || pool->lamp(pool->slot(i).lamp).always);
}

TEST("street lamps: shadows go to the nearest beams and do not flicker when the eye trembles")
{
	const std::vector<StreetLamp> all = town();
	auto pool = std::make_unique<LampPool>();
	pool->setup(all.data(), static_cast<int>(all.size()));
	pool->setBudget({16, 4, 70.0});
	std::array<bool, LampPool::kMost> before{};
	int changes = 0;
	for (int k = 0; k < 600; ++k)
	{
		pool->update({13.5 + 1.2 * std::sin(0.7 * k), 13.5 + 1.2 * std::cos(1.1 * k), 1.2}, 1.0);
		Real farthest = 0.0, nearest = 1e9;
		for (int i = 0; i < LampPool::kMost; ++i)
		{
			const LampPool::Slot& slot = pool->slot(i);
			if (slot.lamp >= 0 && !pool->lamp(slot.lamp).cone()) EXPECT(!slot.shadow);
			if (slot.lamp >= 0 && pool->lamp(slot.lamp).cone()) (slot.shadow ? farthest : nearest) = slot.shadow ? std::max(farthest, slot.distance) : std::min(nearest, slot.distance);
			if (k > 0 && before[static_cast<std::size_t>(i)] != slot.shadow) ++changes;
			before[static_cast<std::size_t>(i)] = slot.shadow;
		}
		EXPECT(farthest < nearest + 6.0);
	}
	EXPECT(shadows(*pool) == 4);
	EXPECT(changes == 0);
}

TEST("street lamps: a smaller budget is obeyed at once, and none at all leaves everything to the pass")
{
	const std::vector<StreetLamp> all = town();
	auto pool = std::make_unique<LampPool>();
	pool->setup(all.data(), static_cast<int>(all.size()));
	pool->setBudget({48, 16, 150.0});
	pool->update({5.0, 5.0, 1.2}, 1.0);
	EXPECT(used(*pool) == 48 && shadows(*pool) == 16 && pool->reach() < 150.0);
	pool->setBudget({8, 2, 50.0});
	pool->update({5.0, 5.0, 1.2}, 1.0);
	EXPECT(used(*pool) == 8 && shadows(*pool) == 2 && pool->reach() <= 50.0);
	pool->setBudget({0, 0, 50.0});
	pool->update({5.0, 5.0, 1.2}, 1.0);
	EXPECT(used(*pool) == 0 && pool->reach() == 0.0 && pool->needed());
}

TEST("street lamps: rows of the file keep their meaning")
{
	const float rows[2 * kLampStride] = {10.0f, 8.0f, -20.0f, 1500.0f, 1.0f, 0.83f, 0.61f, 0.25f, 0.77f, 34.0f, 2.0f, 1.0f, 5.0f, 2.0f, 1800.0f, 1.0f, 0.9f, 0.75f, 0.175f, 0.7f, 20.0f, 3.0f};
	std::array<StreetLamp, 2> out;
	convertLamps(rows, 2, out.data());
	EXPECT(out[0].place.x == 10.0 && out[0].place.y == 20.0 && out[0].place.z == 8.0); // north is -z in the file
	EXPECT(out[0].real && !out[0].always && out[0].cone() && out[1].real && out[1].always);
	EXPECT_NEAR(out[0].colour.y, 0.83, 1e-6);
}
