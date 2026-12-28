#include "Corniche/Traffic.h"

namespace corniche
{
namespace
{
/** Length of the pieces of road that are town or not, metres. */
constexpr Real kStretch = 50.0;
/** Two cars whose middles are closer than that across the road are in each other's way, metres. */
constexpr Real kAbreast = 2.1;
/** Seconds that a struck driver takes to recover from the fright. */
constexpr Real kFright = 4.0;
/** A picture never moves the cars by more than that at once, seconds. */
constexpr Real kStep = 1.0 / 60.0;
/** Between the circles that stand for a car, from its middle, metres, and what two of them measure together: as in js/traffic.js. */
constexpr Real kCircle = 1.45;
constexpr Real kTouch = 1.98;
} // namespace

TrafficShape Traffic::shape(int kind)
{
	// A Range Rover, an e-tron, a Jaguar.
	constexpr TrafficShape shapes[kKinds] = {{2.42, 0.99, 1.84}, {2.45, 1.00, 1.64}, {2.51, 1.02, 1.43}};
	return shapes[std::clamp(kind, 0, kKinds - 1)];
}

Vec3 Traffic::paint(int index)
{
	constexpr Vec3 paints[kPaints] = {{0.006, 0.006, 0.007}, {0.02, 0.022, 0.025}, {0.55, 0.56, 0.57}, {0.30, 0.31, 0.33}, {0.72, 0.72, 0.70}, {0.012, 0.03, 0.09}, {0.20, 0.012, 0.014}, {0.05, 0.055, 0.06}, {0.10, 0.085, 0.065}};
	return paints[std::clamp(index, 0, kPaints - 1)];
}

/** 0 to 1. The generator of Steele, Lea and Flood: the standard library gives other numbers on other machines. */
Real Traffic::chance()
{
	state += 0x9E3779B97F4A7C15ULL;
	unsigned long long z = state;
	z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
	z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
	z ^= z >> 31;
	return static_cast<Real>(z >> 11) * 0x1.0p-53;
}

void Traffic::setup(const Route& inRoute, unsigned seed)
{
	route = inRoute;
	state = seed;
	begun = false;
	towns.fill(0.0f);
	for (int i = 0; i < kMost; ++i)
	{
		TrafficCar& one = cars[static_cast<std::size_t>(i)];
		one = TrafficCar();
		minds[static_cast<std::size_t>(i)] = Mind();
		one.kind = i % kKinds;
		one.paint = std::min(static_cast<int>(chance() * kPaints), kPaints - 1);
		one.seed = chance();
	}
}

void Traffic::setTowns(const StreetLamp* lamps, int lampCount)
{
	towns.fill(0.0f);
	if (!route.valid()) return;
	std::array<int, kStretches> lit{};
	const auto stretch = [this](Real distance) { return static_cast<std::size_t>(std::clamp(static_cast<int>(route.wrapDistance(distance) / kStretch), 0, kStretches - 1)); };
	for (int i = 0; i < lampCount; ++i)
	{
		const StreetLamp& lamp = lamps[i];
		if (lamp.always || !lamp.real) continue;
		const Route::Projection at = route.project(lamp.place, -1);
		// Those of other streets do not count, nor those of a street far below.
		if (std::abs(at.lateral) < 0.5 * route.sample(at.index).width + 5.0 && std::abs(at.height) < 14.0) ++lit[stretch(at.distance)];
	}
	// One lamp every 28 m in a town. A street does not begin at one lamp: three pieces of road share theirs.
	for (Real middle = 0.5 * kStretch; middle < route.length(); middle += kStretch)
	{
		const int found = lit[stretch(middle - kStretch)] + 2 * lit[stretch(middle)] + lit[stretch(middle + kStretch)];
		towns[stretch(middle)] = static_cast<float>(saturate(found / 5.0));
	}
}

Real Traffic::town(Real distance) const { return route.valid() ? static_cast<Real>(towns[static_cast<std::size_t>(std::clamp(static_cast<int>(route.wrapDistance(distance) / kStretch), 0, kStretches - 1))]) : 0.0; }

int Traffic::shown() const
{
	int number = 0;
	for (const TrafficCar& one : cars) number += one.on ? 1 : 0;
	return number;
}

Traffic::Lead Traffic::ahead(Real distance, Real lateral, int direction, int without) const
{
	Lead lead;
	for (int i = 0; i < kMost; ++i)
	{
		const TrafficCar& other = cars[static_cast<std::size_t>(i)];
		if (!other.on || i == without || std::abs(other.lateral - lateral) >= kAbreast) continue;
		const Real gap = route.gap(distance, other.distance) * direction;
		if (gap <= 0.0 || gap >= lead.gap) continue;
		lead.gap = gap;
		// What comes the other way is no better than a wall.
		lead.speed = other.direction == direction ? std::max(0.0, other.speed) : 0.0;
	}
	return lead;
}

Traffic::Lead Traffic::ahead(Real distance, Real lateral, int direction) const { return ahead(distance, lateral, direction, -1); }

bool Traffic::spawn(int index, const TrafficPlayer& player, bool anywhere)
{
	TrafficCar& one = cars[static_cast<std::size_t>(index)];
	Mind& mind = minds[static_cast<std::size_t>(index)];
	// Most of them come from ahead: the player catches up or meets them.
	const int facing = player.along < 0.0 ? -1 : 1;
	const Real sideDraw = chance(), farDraw = chance(), wayDraw = chance(), paceDraw = chance();
	const Real away = anywhere ? (sideDraw * 2.0 - 1.0) * 520.0 : (sideDraw < 0.72 ? 1.0 : -1.0) * facing * (330.0 + farDraw * 160.0);
	if (std::abs(away) < 45.0) return false;
	const Real wished = player.place.distance + away;
	if (!route.closed() && (wished < 10.0 || wished > route.length() - 10.0)) return false;
	const Real distance = route.wrapDistance(wished);
	const int direction = wayDraw < 0.55 ? -1 : 1;
	for (int i = 0; i < kMost; ++i)
	{
		const TrafficCar& other = cars[static_cast<std::size_t>(i)];
		if (i != index && other.on && (other.direction == direction || other.loose) && std::abs(route.gap(distance, other.distance)) < 26.0) return false;
	}
	one.direction = direction;
	one.distance = distance;
	one.loose = false;
	one.brake = 0.0;
	mind = Mind();
	mind.pace = 0.9 + 0.3 * paceDraw;
	one.speed = std::min(mind.pace * usual(distance), allowed(distance, direction));
	one.on = true;
	++one.placed;
	pose(index);
	return true;
}

void Traffic::reset(const TrafficPlayer& player)
{
	seenAt = player.place.distance;
	begun = true;
	for (TrafficCar& one : cars) one.on = one.loose = false;
	for (int i = 0; i < count; ++i)
		for (int attempt = 0; attempt < 8 && !spawn(i, player, true); ++attempt) {}
}

void Traffic::clear(const Route::Projection& place)
{
	for (TrafficCar& one : cars)
		if (one.on && std::abs(route.gap(place.distance, one.distance)) < 14.0 && std::abs(one.lateral - place.lateral) < kAbreast + 0.4) one.on = one.loose = false;
}

void Traffic::strike(int index)
{
	TrafficCar& one = cars[static_cast<std::size_t>(index)];
	if (!one.on) return;
	one.loose = true;
	minds[static_cast<std::size_t>(index)].still = 0.0;
	minds[static_cast<std::size_t>(index)].hint = -1;
}

void Traffic::carry(int index, const Vec3& position, const Quat& rotation, const Vec3& velocity)
{
	TrafficCar& one = cars[static_cast<std::size_t>(index)];
	if (!one.on || !one.loose || !isFinite(position) || !isFinite(velocity)) return;
	Mind& mind = minds[static_cast<std::size_t>(index)];
	const Route::Projection at = route.project(position, mind.hint);
	mind.hint = at.index;
	const RoutePoint road = route.at(at.distance);
	one.position = position;
	one.rotation = rotation;
	one.velocity = velocity;
	one.distance = at.distance;
	one.lateral = at.lateral;
	one.tunnel = road.tunnel;
	one.speed = dot(velocity, road.tangent) * one.direction;
}

bool Traffic::closeTo(int index, const Vec3& position, const Quat& rotation, const Vec3& velocity) const
{
	const TrafficCar& one = cars[static_cast<std::size_t>(index)];
	const Vec3 between = position - one.position;
	if (!one.on || dot(between, between) > 400.0) return false;
	const Vec3 mine = one.rotation.rotate({kCircle, 0.0, 0.0}), theirs = rotation.rotate({kCircle, 0.0, 0.0});
	// Half a tenth of a second ahead, and a hand's breadth.
	const Vec3 closing = velocity - one.velocity;
	const Real room = kTouch + 0.15 + 0.05 * length(closing);
	for (int a = -1; a <= 1; ++a)
		for (int b = -1; b <= 1; ++b)
		{
			const Vec3 apart = between + theirs * a - mine * b;
			// Who stands close behind another, or draws away from them, touches nobody.
			if (dot(apart, apart) < room * room && dot(closing, apart) < -0.2 * length(apart)) return true;
		}
	return false;
}

Real Traffic::usual(Real distance) const { return mix(20.0, 12.5, town(distance)); }

Real Traffic::allowed(Real distance, int direction) const
{
	// The tightest bend of the next fifty metres.
	Real bend = 0.004;
	for (Real look = 0.0; look < 52.0; look += 4.0) bend = std::max(bend, std::abs(route.at(distance + look * direction).curvature));
	return std::sqrt(3.2 / bend);
}

void Traffic::drive(int index, const TrafficPlayer& player, Real dt)
{
	TrafficCar& one = cars[static_cast<std::size_t>(index)];
	Mind& mind = minds[static_cast<std::size_t>(index)];

	Real target = std::min(mind.pace * usual(one.distance), allowed(one.distance, one.direction));

	Lead lead = ahead(one.distance, one.lateral, one.direction, index);
	if (std::abs(player.place.lateral - one.lateral) < kAbreast && std::abs(player.place.height) < 4.0)
	{
		const Real gap = route.gap(one.distance, player.place.distance) * one.direction;
		if (gap > 0.0 && gap < lead.gap) lead = {gap, std::max(0.0, player.along * one.direction)};
	}
	if (lead.gap < 60.0) target = std::min(target, following(lead, one.speed));

	mind.acceleration = clampReal((target - one.speed) * 1.6, -7.0, 2.4);
	one.speed = std::max(0.0, one.speed + mind.acceleration * dt);
	one.brake += ((mind.acceleration < -0.8 || (one.speed < 0.3 && target < 0.3) ? 1.0 : 0.0) - one.brake) * lagFactor(dt, 1.0 / 14.0);
	one.distance = route.wrapDistance(one.distance + one.speed * one.direction * dt);
	// Back to the lane while it rolls, not sideways on the spot.
	const Real rolling = saturate(one.speed / 3.0);
	mind.aside -= mind.aside * lagFactor(dt * rolling, 2.0);
	mind.askew -= mind.askew * lagFactor(dt * rolling, 0.83);
	pose(index);
}

void Traffic::pose(int index)
{
	TrafficCar& one = cars[static_cast<std::size_t>(index)];
	const Mind& mind = minds[static_cast<std::size_t>(index)];
	// Nobody drives along a ruler.
	const Real lateral = -kLane * one.direction + 0.18 * std::sin(0.02 * one.distance + 40.0 * one.seed) + mind.aside;
	const auto place = [&](Real distance) { const RoutePoint at = route.at(distance); return at.position + at.left * lateral; };
	const RoutePoint road = route.at(one.distance);
	const Vec3 front = place(one.distance + 1.5 * one.direction), behind = place(one.distance - 1.5 * one.direction);
	const Vec3 way = normalized(front - behind, road.tangent * one.direction);
	one.lateral = lateral;
	one.tunnel = road.tunnel;
	// Halfway between the road below the middle and that below the axles: over a crest the wheels do not hang in the air.
	one.position = (road.position + road.left * lateral) * 0.5 + (front + behind) * 0.25;
	const Real pitch = -std::asin(clampReal(way.z, -1.0, 1.0)), roll = std::asin(clampReal(road.left.z * one.direction / std::max(0.2, std::cos(pitch)), -1.0, 1.0));
	// Under braking the nose goes down a little.
	one.rotation = Quat::fromYawPitchRoll(std::atan2(way.y, way.x) + mind.askew, pitch - 0.0025 * mind.acceleration, roll);
	one.velocity = way * one.speed;
}

void Traffic::wait(int index, const TrafficPlayer& player, Real dt)
{
	TrafficCar& one = cars[static_cast<std::size_t>(index)];
	Mind& mind = minds[static_cast<std::size_t>(index)];
	one.brake += (1.0 - one.brake) * lagFactor(dt, 1.0 / 14.0);
	mind.still = length(one.velocity) < 0.4 ? mind.still + dt : 0.0;
	if (mind.still < kFright) return;
	const RoutePoint road = route.at(one.distance);
	const Vec3 nose = one.rotation.rotate({1.0, 0.0, 0.0}), up = one.rotation.rotate({0.0, 0.0, 1.0}), way = road.tangent * one.direction;
	const Real askew = std::atan2(way.x * nose.y - way.y * nose.x, way.x * nose.x + way.y * nose.y);
	const Real aside = one.lateral + kLane * one.direction - 0.18 * std::sin(0.02 * one.distance + 40.0 * one.seed);
	const Vec3 above = one.position - road.position - road.left * one.lateral;
	if (up.z > 0.9 && std::abs(askew) < 0.6 && std::abs(aside) < 1.3 && std::abs(above.z) < 0.6)
	{
		one.loose = false;
		one.speed = 0.0;
		mind.aside = aside;
		mind.askew = askew;
		mind.acceleration = 0.0;
		pose(index);
		return;
	}
	// A wreck stays where it is until nobody can see how it disappears.
	if (std::abs(route.gap(one.distance, player.place.distance)) > 200.0) one.on = one.loose = false;
}

void Traffic::step(const TrafficPlayer& player, Real dt)
{
	for (int i = 0; i < kMost; ++i)
	{
		TrafficCar& one = cars[static_cast<std::size_t>(i)];
		if (one.on)
		{
			const Real away = std::abs(route.gap(one.distance, player.place.distance));
			if (away > kReach || (i >= count && (away > 120.0 || count == 0)) || (!route.closed() && (one.distance < 5.0 || one.distance > route.length() - 5.0))) one.on = one.loose = false;
		}
		if (!one.on)
		{
			if (i < count) spawn(i, player, false);
			continue;
		}
		// One too many falls behind.
		if (i >= count) minds[static_cast<std::size_t>(i)].pace = 0.4;
		if (one.loose) wait(i, player, dt);
		else drive(i, player, dt);
	}
}

void Traffic::update(const TrafficPlayer& player, Real dt)
{
	if (!route.valid() || !(dt > 0.0)) return;
	// The player has been put somewhere else.
	if (!begun || std::abs(route.gap(seenAt, player.place.distance)) > 60.0) reset(player);
	seenAt = player.place.distance;
	const int steps = std::clamp(static_cast<int>(std::ceil(dt / kStep - 1e-6)), 1, 12);
	const Real each = std::min(dt / steps, 2.0 * kStep);
	for (int i = 0; i < steps; ++i) step(player, each);
}
} // namespace corniche
