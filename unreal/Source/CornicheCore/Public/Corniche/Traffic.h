// The other cars on the road: they keep to the right, hold their distance, slow down for bends, wait behind the player, and stop when somebody runs into them.
// This is what their drivers do. Where nobody touches them the bodies in the engine follow; once struck a body is left to the physics, and the driver takes it back when it stands still in its lane.
// Game thread, once per picture, no allocation. The same seed gives the same cars.
#pragma once

#include "Corniche/LampPool.h"
#include "Corniche/Route.h"

namespace corniche
{
/** What the drivers know of the player. */
struct TrafficPlayer
{
	Route::Projection place{};
	Real along = 0.0;                // m/s along the road, negative against its direction
};

/** Outside of one kind of car, metres. */
struct TrafficShape
{
	Real halfLength = 2.45, halfWidth = 1.0, height = 1.6;
};

struct TrafficCar
{
	bool on = false;
	/** Struck: the engine moves it, and the host says every picture where it is. */
	bool loose = false;
	int kind = 0;
	int paint = 0;
	int direction = 1;               // 1 along the road, -1 against it
	Real distance = 0.0, lateral = 0.0; // centre of the car on the road
	Real speed = 0.0;                // m/s, its own way
	Real brake = 0.0;                // how bright its brake lamps are, 0 to 1
	Real seed = 0.0;                 // 0 to 1, its own
	bool tunnel = false;
	Vec3 position{};                 // of the road below its middle
	Quat rotation{};
	Vec3 velocity{};
	/** Counts how often it has been put somewhere else: the body has to jump there. */
	unsigned placed = 0;
};

class CORNICHECORE_API Traffic
{
public:
	static constexpr int kMost = 24;
	static constexpr int kKinds = 3;
	static constexpr int kPaints = 9;
	/** Beyond that from the player a car no longer exists, metres. */
	static constexpr Real kReach = 560.0;
	/** Two lanes of the right width, whatever the width of the road. */
	static constexpr Real kLane = 1.9;

	/** In the order of Pipeline/corniche_world/traffic.py. */
	static TrafficShape shape(int kind);
	/** Linear colour of a paint. */
	static Vec3 paint(int index);

	void setup(const Route& inRoute, unsigned seed);
	/** Streets with lamps are those of a town: people drive slower there. Tunnels are lit as well, but do not count. */
	void setTowns(const StreetLamp* lamps, int lampCount);
	/** How many cars there are around the player. */
	void setCount(int wanted) { count = std::clamp(wanted, 0, kMost); }

	void update(const TrafficPlayer& player, Real dt);
	/** Everybody somewhere else, nobody near the player. */
	void reset(const TrafficPlayer& player);

	/** Room for a car that is about to be put here. */
	void clear(const Route::Projection& place);

	/** Somebody has run into this car. */
	void strike(int index);
	/** Where the engine has pushed a loose car. */
	void carry(int index, const Vec3& position, const Quat& rotation, const Vec3& velocity);
	/** True when the player is about to run into this car, or the other way round: from then on the engine alone may move both. */
	bool closeTo(int index, const Vec3& position, const Quat& rotation, const Vec3& velocity) const;

	const TrafficCar& car(int index) const { return cars[static_cast<std::size_t>(index)]; }
	int shown() const;
	/** 0 in the hills, 1 in a street. */
	Real town(Real distance) const;

	struct Lead
	{
		Real gap = 1.0e4;            // metres from middle to middle
		Real speed = 0.0;            // m/s, in the direction that was asked for
	};
	/** The nearest car in front of a place on the road, for somebody who drives in this direction. */
	Lead ahead(Real distance, Real lateral, int direction) const;
	/** Speed at which one can still stop behind that car. */
	static Real following(const Lead& lead, Real speed) { return std::max(0.0, lead.speed + (lead.gap - 8.0 - 0.9 * speed) * 0.55); }

private:
	/** What a driver keeps in mind. */
	struct Mind
	{
		Real pace = 1.0;             // of what is usual: some are in a hurry
		Real aside = 0.0;            // metres from where the car should be, after a knock
		Real askew = 0.0;            // radians
		Real still = 0.0;            // seconds without moving, once struck
		Real acceleration = 0.0;
		int hint = -1;
	};

	void step(const TrafficPlayer& player, Real dt);
	void drive(int index, const TrafficPlayer& player, Real dt);
	void wait(int index, const TrafficPlayer& player, Real dt);
	bool spawn(int index, const TrafficPlayer& player, bool anywhere);
	void pose(int index);
	/** What people drive here on a straight, m/s. */
	Real usual(Real distance) const;
	/** Speed at which the bends ahead can be taken in comfort. */
	Real allowed(Real distance, int direction) const;
	Lead ahead(Real distance, Real lateral, int direction, int without) const;
	Real chance();

	static constexpr int kStretches = 1024;
	Route route;
	std::array<TrafficCar, kMost> cars{};
	std::array<Mind, kMost> minds{};
	std::array<float, kStretches> towns{};
	int count = kMost;
	unsigned long long state = 1;
	Real seenAt = 0.0;
	bool begun = false;
};
} // namespace corniche
