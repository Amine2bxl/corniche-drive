#include "Corniche/Effects.h"

#include <algorithm>

namespace corniche
{
namespace
{
/** How a kind of puff looks and moves. */
struct Manner
{
	std::array<float, 3> colour;     // of the matter, linear
	Real settle;                     // seconds until it goes with the wind
	Real rise;                       // m/s
	Real born, growth;               // metres, metres per square root of a second
	Real life;                       // seconds
	Real mostPerSecond;
};
constexpr std::array<Manner, static_cast<std::size_t>(PuffKind::Count)> kManners = {{
	/* Smoke */ {{0.70f, 0.72f, 0.75f}, 0.45, 0.55, 0.30, 0.95, 2.6, 42.0},
	/* Spray */ {{0.84f, 0.86f, 0.88f}, 0.55, -0.18, 0.34, 0.85, 1.5, 40.0},
	/* Dust  */ {{0.46f, 0.37f, 0.27f}, 0.50, 0.10, 0.32, 0.90, 3.2, 30.0},
	/* Water */ {{0.86f, 0.90f, 0.92f}, 0.90, -5.50, 0.55, 1.10, 2.2, 110.0},
}};
constexpr const Manner& mannerOf(PuffKind kind) { return kManners[static_cast<std::size_t>(kind)]; }

/** Wind a metre above the ground, as a share of the one that the weather gives at ten metres. */
constexpr Real kLowWind = 0.65;
/** A rectangle is wider than the ball that it shows: the material fades it out before its edges. */
constexpr Real kMargin = 1.3;

/**
 * Temperature of the rubber while it touches the road, degrees C. The tread keeps the heat of a whole turn, but a point that slides gets all of it at once:
 * the skin warms by 2 q sqrt(t / (pi k rho c)), with the heat q on each square metre during the time t that the point spends in the contact.
 */
Real contactTemperature(const TyreSpec& tyre, const VisualWheel& wheel)
{
	const Real patch = 0.13 * std::sqrt(std::max(wheel.load, 200.0) / 4500.0), tread = std::abs(wheel.spinSpeed) * tyre.radius;
	const Real heat = 0.46 * wheel.slidePower / (tyre.width * patch), time = std::min(0.35, patch / std::max(tread, 0.05));
	return wheel.treadTemperature + 1.42e-3 * heat * std::sqrt(time);
}

/** What a flame and a spark send, in thousands of cd/m². A candle has 10; iron at 2000 K has 450, and a hundredth of it once it is down to 1400 K. `old`: 0 at birth, 1 at the end. */
Real flameLight(Real heat, Real old) { return heat * 9.0 * square(1.0 - old); }
Real sparkLight(Real heat, Real old) { return heat * 600.0 * square(square(1.0 - 0.65 * old)) * std::min(1.0, 6.0 * (1.0 - old)); }
Real flameSize(Real size, Real old) { return size * (0.5 + 1.1 * std::sqrt(old)); }

constexpr bool isHard(SurfaceKind kind) { return kind != SurfaceKind::Gravel && kind != SurfaceKind::Grass; }

/** The way square to the line of sight, or nothing. */
Vec3 across(const Vec3& v, const Vec3& sight) { return v - sight * dot(v, sight); }
} // namespace

// ---------------------------------------------------------------- what hangs in the air
void Puffs::move(Puff& puff, const Vec3& wind, Real dt)
{
	const Manner& manner = mannerOf(puff.kind);
	const Vec3 drift = wind * kLowWind + Vec3{0.0, 0.0, manner.rise};
	const Real kept = std::exp(-dt / manner.settle);
	puff.position += drift * dt + (puff.velocity - drift) * (manner.settle * (1.0 - kept));
	puff.velocity = drift + (puff.velocity - drift) * kept;
	puff.age += dt;
	// The ball rests on the road, it does not sink into it.
	const Real sunk = puff.ground + 0.30 * puff.size() - dot(puff.position, puff.normal);
	if (sunk > 0.0) puff.position += puff.normal * sunk;
}

void Puffs::add(const Puff& puff, const Vec3& wind, Real late)
{
	std::size_t slot = count;
	if (count < kCapacity) order[ordered++] = static_cast<unsigned short>(count++);
	else
	{
		slot = 0;
		Real least = 1e9;
		for (std::size_t i = 0; i < count; ++i)
		{
			const Real left = puffs[i].matter * puffs[i].presence() / square(puffs[i].size());
			if (left < least) { least = left; slot = i; }
		}
	}
	puffs[slot] = puff;
	move(puffs[slot], wind, late);
}

void Puffs::update(const Vec3& wind, Real dt)
{
	constexpr unsigned short kGone = 0xFFFF;
	std::array<unsigned short, kCapacity> moved;
	std::size_t alive = 0;
	for (std::size_t i = 0; i < count; ++i)
	{
		Puff& puff = puffs[i];
		move(puff, wind, dt);
		moved[i] = puff.age < puff.life ? static_cast<unsigned short>(alive) : kGone;
		if (moved[i] == kGone) continue;
		if (alive != i) puffs[alive] = puff;
		++alive;
	}
	std::size_t kept = 0;
	for (std::size_t i = 0; i < ordered; ++i)
		if (order[i] < count && moved[order[i]] != kGone) order[kept++] = moved[order[i]];
	count = alive;
	ordered = kept;
}

std::size_t Puffs::draw(const Vec3& eye, Sprite* out, std::size_t most)
{
	std::array<Real, kCapacity> far;
	for (std::size_t i = 0; i < count; ++i) far[i] = dot(puffs[i].position - eye, puffs[i].position - eye);
	for (std::size_t i = 1; i < ordered; ++i)
	{
		const unsigned short one = order[i];
		std::size_t at = i;
		for (; at > 0 && far[order[at - 1]] < far[one]; --at) order[at] = order[at - 1];
		order[at] = one;
	}

	std::size_t written = 0;
	for (std::size_t i = 0; i < ordered && written < most; ++i)
	{
		const Puff& puff = puffs[order[i]];
		const Real distance = std::sqrt(far[order[i]]), size = puff.size();
		if (distance < 0.05) continue;
		const Vec3 sight = (puff.position - eye) / distance;
		const Vec3 stretch = across(puff.stretch, sight);
		const Real longer = length(stretch);
		// Close to the eye a flat picture gives itself away: it fades before one goes through it.
		const Real depth = puff.matter / (size * (size + 2.0 * longer)) * puff.presence() * smoothStep(0.25 * size, 1.1 * size + 0.3, distance);
		if (depth < 0.004) continue;

		Vec3 along;
		if (longer > 0.15 * size) along = stretch / longer;
		else
		{
			const Vec3 side = normalized(cross(sight, std::abs(sight.z) < 0.95 ? Vec3{0, 0, 1} : Vec3{1, 0, 0}));
			const Real turn = kTwoPi * puff.chance + (puff.chance - 0.5) * 1.6 * puff.age;
			along = side * std::cos(turn) + cross(side, sight) * std::sin(turn);
		}
		Sprite& sprite = out[written++];
		const Manner& manner = mannerOf(puff.kind);
		sprite.centre = puff.position;
		sprite.along = along * (0.5 * kMargin * size + longer);
		sprite.across = cross(sight, along) * (0.5 * kMargin * size);
		sprite.colour = {manner.colour[0], manner.colour[1], manner.colour[2], static_cast<float>(std::min(depth, 6.0))};
		sprite.more = {static_cast<float>(puff.chance), static_cast<float>(puff.age / puff.life), static_cast<float>(puff.kind), static_cast<float>(size)};
	}
	return written;
}

// ---------------------------------------------------------------- what stays on the road
void TyreMarks::clear()
{
	lift();
	next = used = 0;
	dirtyCount = 0;
}

void TyreMarks::touch(std::size_t slot) { dirtyCount = std::max(dirtyCount, (next + kCapacity - slot - 1) % kCapacity + 1); }

void TyreMarks::begin(Pen& pen, const Vec3& contact, Real darkness, Real run)
{
	pen.down = true;
	pen.slot = next;
	pen.from = contact;
	pen.darkness = darkness;
	pen.run = run;
	next = (next + 1) % kCapacity;
	used = std::max(used, pen.slot + 1);
	dirtyCount = std::min(kCapacity, dirtyCount + 1);
	pieces[pen.slot] = Sprite();
	pieces[pen.slot].centre = contact;
}

void TyreMarks::trace(int wheel, const Vec3& contact, const Vec3& normal, Real width, Real darkness, bool soft)
{
	Pen& pen = pens[static_cast<std::size_t>(wheel)];
	if (darkness < 0.015 || soft != pen.soft) pen.down = false;
	pen.soft = soft;
	if (darkness < 0.015) return;
	if (!pen.down)
	{
		pen.way = {};
		begin(pen, contact, darkness, 0.0);
		return;
	}
	const Vec3 gap = contact - pen.from;
	const Real far = length(gap);
	if (far < 0.03) return;
	if (far > 6.0) { pen.down = false; return; }                         // no car slides that far in one picture
	const Vec3 way = gap / far;
	Sprite& piece = pieces[pen.slot];
	piece.centre = pen.from + gap * 0.5;
	piece.along = gap * 0.5;
	piece.across = normalized(cross(way, normal), {0.0, 1.0, 0.0}) * (0.5 * width);
	piece.colour = {static_cast<float>(pen.darkness), static_cast<float>(darkness), soft ? 1.0f : 0.0f, 0.0f};
	piece.more = {static_cast<float>(wheel) * 0.25f, 0.0f, static_cast<float>(far), static_cast<float>(pen.run)};
	touch(pen.slot);
	// A new piece as soon as this one is long enough for a straight line, or no longer follows the bend.
	const bool bent = dot(pen.way, pen.way) > 0.0 && dot(pen.way, way) < 0.9994;
	if (far > 0.55 || (bent && far > 0.10))
	{
		pen.way = way;
		begin(pen, contact, darkness, pen.run + far);
	}
}

bool TyreMarks::changed(std::size_t& first, std::size_t& number)
{
	number = std::min(dirtyCount, used);
	first = (next + kCapacity - number) % kCapacity;
	dirtyCount = 0;
	return number > 0;
}

// ---------------------------------------------------------------- what shines
void Glow::add(const Spark& spark)
{
	std::size_t slot = count;
	if (count < kCapacity) ++count;
	else
	{
		slot = 0;
		for (std::size_t i = 1; i < count; ++i)
			if (sparks[i].life - sparks[i].age < sparks[slot].life - sparks[slot].age) slot = i;
	}
	sparks[slot] = spark;
}

void Glow::update(Real dt)
{
	std::size_t alive = 0;
	for (std::size_t i = 0; i < count; ++i)
	{
		Spark spark = sparks[i];
		spark.age += dt;
		if (spark.age >= spark.life) continue;
		if (spark.flame)
		{
			spark.position += spark.velocity * dt;
			spark.velocity *= std::exp(-dt / 0.05);
		}
		else
			for (Real left = dt; left > 1e-9;)
			{
				const Real step = std::min(left, 1.0 / 120.0);
				left -= step;
				spark.velocity += Vec3{0.0, 0.0, -kGravity} * step;
				spark.velocity *= std::exp(-step / 0.8);
				spark.position += spark.velocity * step;
				const Real above = dot(spark.position, spark.normal) - spark.ground, into = dot(spark.velocity, spark.normal);
				if (above < 0.0)
				{
					spark.position -= spark.normal * above;
					if (into < 0.0) spark.velocity = (spark.velocity - spark.normal * into) * 0.7 - spark.normal * (0.35 * into);
				}
			}
		sparks[alive++] = spark;
	}
	count = alive;
}

std::size_t Glow::draw(const Vec3& eye, const Vec3& eyeVelocity, Real shutter, Sprite* out, std::size_t most) const
{
	std::size_t written = 0;
	for (std::size_t i = 0; i < count && written < most; ++i)
	{
		const Spark& spark = sparks[i];
		const Vec3 toward = spark.position - eye;
		const Real distance = length(toward);
		if (distance < 0.1) continue;
		const Vec3 sight = toward / distance;
		const Real old = spark.age / spark.life;
		Sprite& sprite = out[written++];
		sprite.centre = spark.position;
		sprite.more = {static_cast<float>(spark.chance), static_cast<float>(old), spark.flame ? 1.0f : 0.0f, 0.0f};
		if (spark.flame)
		{
			// A flame leaves the pipe blue, then yellow, and is gone before one has seen it well.
			const Vec3 way = across(spark.velocity, sight);
			const Real size = flameSize(spark.size, old), longer = std::min(0.8 * size, 0.02 * length(way));
			const Vec3 along = normalized(way, normalized(cross(sight, {0, 0, 1}), {1, 0, 0}));
			sprite.along = along * (0.5 * size + longer);
			sprite.across = cross(sight, along) * (0.5 * size);
			const Real light = flameLight(spark.heat, old);
			sprite.colour = {static_cast<float>(light), static_cast<float>(light * mix(0.62, 0.42, old)), static_cast<float>(light * mix(0.75, 0.12, std::sqrt(old))), 1.0f};
			continue;
		}
		// Thinner than a pixel, a spark is drawn one pixel wide and as much darker: the light that it sends stays the same.
		const Vec3 trail = across((spark.velocity - eyeVelocity) * shutter, sight);
		const Real wide = std::max(spark.size, 0.0014 * distance), longer = length(trail);
		const Vec3 along = longer > 1e-6 ? trail / longer : normalized(cross(sight, {0, 0, 1}), {1, 0, 0});
		sprite.along = along * (0.5 * (longer + wide));
		sprite.across = cross(sight, along) * (0.5 * wide);
		const Real warm = 1.0 - old, light = sparkLight(spark.heat, old) * square(spark.size) / (wide * (longer + wide));
		sprite.colour = {static_cast<float>(light), static_cast<float>(light * mix(0.36, 0.76, warm)), static_cast<float>(light * mix(0.06, 0.42, warm)), 1.0f};
	}
	return written;
}

Real Glow::lamp(Vec3& place) const
{
	Real sum = 0.0;
	Vec3 middle{};
	for (std::size_t i = 0; i < count; ++i)
	{
		const Spark& spark = sparks[i];
		const Real old = spark.age / spark.life;
		// A ball sends its brightness times the disc that one sees of it; half of a flame is holes.
		const Real light = 1000.0 * 0.25 * kPi * (spark.flame ? 0.5 * flameLight(spark.heat, old) * square(flameSize(spark.size, old)) : sparkLight(spark.heat, old) * square(spark.size));
		sum += light;
		middle += spark.position * light;
	}
	if (sum > 0.0) place = middle / sum;
	return sum;
}

// ---------------------------------------------------------------- what a car does
Real RoadEffects::chance()
{
	dice ^= dice << 13;
	dice ^= dice >> 17;
	dice ^= dice << 5;
	return static_cast<Real>(dice & 0xFFFFFFu) / 16777216.0;
}

Vec3 RoadEffects::anyWay()
{
	const Real height = 2.0 * chance() - 1.0, turn = kTwoPi * chance(), ring = std::sqrt(std::max(0.0, 1.0 - height * height));
	return {ring * std::cos(turn), ring * std::sin(turn), height};
}

void RoadEffects::clear()
{
	puffs.clear();
	marks.clear();
	glow.clear();
	jump();
}

void RoadEffects::jump()
{
	marks.lift();
	for (Source& source : sources) source = Source();
	owedWater = 0.0;
}

RoadEffects::Output RoadEffects::outputOf(const TyreSpec& tyre, const VisualWheel& wheel, Real speed)
{
	Output out;
	if (!wheel.grounded || wheel.load < 50.0) return out;
	const Real tread = std::abs(wheel.spinSpeed) * tyre.radius, wide = tyre.width / 0.3;
	const Real dry = 1.0 - saturate(wheel.waterMm / 0.4);
	if (isHard(wheel.surface))
	{
		if (wheel.surface != SurfaceKind::Metal)
		{
			// Rubber smokes where it burns: under a wheel that is locked or spins, long before the whole tread is hot.
			out.smoke = 9.0e-5 * wheel.slidePower * smoothStep(125.0, 235.0, contactTemperature(tyre, wheel)) * mix(0.10, 1.0, dry);
			// Energy lost on each square metre that goes under the tyre: what is torn off stays there.
			out.rubber = wheel.slidePower / (std::max(speed, 0.6) * tyre.width) * dry;
		}
		// Water that the tread throws up and beats into mist.
		const Real film = std::min(wheel.waterMm, 4.0);
		if (film > 0.02) out.spray = 0.024 * std::pow(film, 0.7) * std::pow(std::max(tread, speed), 1.5) * wide * smoothStep(5.0, 16.0, std::max(tread, speed));
	}
	else
	{
		const Real loose = wheel.surface == SurfaceKind::Gravel ? 1.0 : 0.30;
		out.dust = loose * dry * wide * (0.030 * std::pow(speed, 1.5) + 0.40 * wheel.slideSpeed);
		out.rubber = 0.0;
	}
	return out;
}

void RoadEffects::update(const VehicleSpec& spec, const VisualState& shown, const Vec3& wind, Real dt)
{
	if (!(dt > 0.0)) return;
	puffs.update(wind, dt);
	glow.update(dt);

	const Real speed = length(shown.velocity);
	for (int i = 0; i < kWheels; ++i)
	{
		const VisualWheel& wheel = shown.wheels[static_cast<std::size_t>(i)];
		const TyreSpec& tyre = spec.axleOf(i).tyre;
		Source& source = sources[static_cast<std::size_t>(i)];
		if (!wheel.grounded || !isFinite(wheel.contact))
		{
			source = Source();
			marks.trace(i, wheel.contact, wheel.normal, 0.0, 0.0, false);
			continue;
		}
		if (source.known && length(wheel.contact - source.contact) > 8.0 + 2.0 * speed * dt) source = Source();
		const Vec3 before = source.known ? source.contact : wheel.contact;
		source.contact = wheel.contact;
		source.known = true;

		const Output out = outputOf(tyre, wheel, speed);
		const Vec3 heading = shown.rotation.rotate({std::cos(wheel.steer), std::sin(wheel.steer), 0.0});
		const Vec3 left = shown.rotation.rotate({-std::sin(wheel.steer), std::cos(wheel.steer), 0.0});
		// The way the rubber moves over the road: backwards when the wheel spins, forwards when it is locked.
		const Vec3 rubbing = shown.velocity - heading * (wheel.spinSpeed * tyre.radius);

		const std::array<Real, 3> matter = {out.smoke, out.spray, out.dust};
		for (std::size_t k = 0; k < matter.size(); ++k)
		{
			if (matter[k] < 0.02) { source.owed[k] = 0.0; continue; }
			const PuffKind kind = static_cast<PuffKind>(k);
			const Manner& manner = mannerOf(kind);
			const Real perSecond = detail * std::min(manner.mostPerSecond, 9.0 + 0.8 * speed + 6.0 * matter[k]);
			source.owed[k] = std::min(source.owed[k] + perSecond * dt, 24.0);
			while (source.owed[k] >= 1.0)
			{
				source.owed[k] -= 1.0;
				const Real late = std::min(source.owed[k] / perSecond, dt);
				Puffs::Puff puff;
				puff.kind = kind;
				puff.chance = chance();
				puff.normal = wheel.normal;
				puff.position = wheel.contact + (before - wheel.contact) * (late / dt) + left * ((chance() - 0.5) * tyre.width) + wheel.normal * 0.10 - heading * (0.15 * signOf(shown.speed));
				puff.ground = dot(wheel.contact, wheel.normal);
				puff.stretch = shown.velocity * (0.5 / perSecond);
				puff.life = manner.life * (0.7 + 0.6 * chance());
				puff.born = manner.born * (0.85 + 0.3 * chance());
				puff.growth = manner.growth * (0.75 + 0.5 * chance());
				puff.matter = matter[k] / perSecond * (0.6 + 0.8 * chance());
				const Vec3 any = anyWay();
				if (kind == PuffKind::Smoke) puff.velocity = shown.velocity * 0.12 + rubbing * 0.30 + any * 0.7 + wheel.normal * (0.3 + 0.5 * chance());
				else if (kind == PuffKind::Spray) puff.velocity = shown.velocity * (0.30 + 0.15 * chance()) + any * (0.4 + 0.02 * speed) + wheel.normal * (0.8 + 0.055 * speed) + left * (sideOf(i) * (isFront(i) ? 0.05 : 0.02) * speed);
				else puff.velocity = shown.velocity * 0.22 + rubbing * 0.20 + any * 0.8 + wheel.normal * (0.5 + 0.02 * speed);
				puffs.add(puff, wind, late);
			}
		}

		// The mark is as wide as the patch of the tyre seen from the way it goes.
		const Vec3 way = speed > 0.3 ? shown.velocity / speed : heading;
		const Real straight = std::abs(dot(way, heading)), aside = std::sqrt(std::max(0.0, 1.0 - square(straight)));
		const Real width = 0.92 * tyre.width * straight + 0.13 * aside;
		Real darkness = 0.0;
		if (isHard(wheel.surface)) darkness = 1.0 - std::exp(-std::max(0.0, out.rubber - 400.0) / 11000.0);
		else darkness = speed > 0.3 || wheel.slideSpeed > 0.5 ? saturate(0.16 + 0.07 * wheel.slideSpeed) : 0.0;
		marks.trace(i, wheel.contact, wheel.normal, width, darkness, !isHard(wheel.surface));
	}
}

void RoadEffects::splash(const VehicleSpec& spec, const VisualState& shown, Real surface, const Vec3& wind, Real dt)
{
	// Below that the sea only laps against the doors; under the surface nothing reaches the air any more.
	constexpr Real kLapping = 4000.0;
	if (!(dt > 0.0) || shown.splashPower < kLapping || shown.underWater > 0.97) { owedWater = 0.0; return; }
	const Manner& manner = mannerOf(PuffKind::Water);
	const Real speed = length(shown.velocity), matter = 1.1e-4 * (shown.splashPower - kLapping); // m² each second
	const Real perSecond = detail * std::min(manner.mostPerSecond, 20.0 + 3.5 * matter);
	const Real halfLength = 0.5 * (spec.axles[0].x - spec.axles[1].x) + 0.9, halfWidth = 0.5 * spec.axles[0].track + 0.15;
	owedWater = std::min(owedWater + perSecond * dt, 24.0);
	while (owedWater >= 1.0)
	{
		owedWater -= 1.0;
		// Around the body, where the sea is torn open, and away from it.
		const Real turn = kTwoPi * chance(), x = std::cos(turn), y = std::sin(turn), most = std::max(std::abs(x), std::abs(y));
		Vec3 edge = shown.rotation.rotate({x / most * halfLength, y / most * halfWidth, 0.0});
		edge.z = 0.0;
		const Vec3 out = normalized(edge, {1.0, 0.0, 0.0});
		Puffs::Puff puff;
		puff.kind = PuffKind::Water;
		puff.chance = chance();
		puff.position = Vec3{shown.position.x, shown.position.y, surface + 0.15} + edge;
		puff.ground = surface;
		puff.life = manner.life * (0.7 + 0.6 * chance());
		puff.born = manner.born * (0.8 + 0.5 * chance());
		puff.growth = manner.growth * (0.75 + 0.5 * chance());
		puff.matter = matter / perSecond * (0.6 + 0.8 * chance());
		puff.velocity = Vec3{shown.velocity.x, shown.velocity.y, 0.0} * (0.25 + 0.2 * chance()) + out * (0.6 + 0.30 * speed * chance()) + Vec3{0.0, 0.0, 2.0 + std::min(speed, 18.0) * (0.35 + 0.45 * chance())};
		puffs.add(puff, wind, std::min(owedWater / perSecond, dt));
	}
}

void RoadEffects::scrape(const Vec3& point, const Vec3& normal, const Vec3& sliding, Real impulse)
{
	const Real speed = length(sliding);
	if (!isFinite(point) || !isFinite(sliding) || speed < 3.0 || impulse < 8.0) return;
	const int number = std::min(26, static_cast<int>(0.020 * speed * std::sqrt(impulse) + chance()));
	const Vec3 away = normalized(normal);
	for (int i = 0; i < number; ++i)
	{
		Glow::Spark spark;
		spark.position = point + away * 0.01;
		spark.velocity = sliding * (0.35 + 0.6 * chance()) + (anyWay() + away * 0.9) * (0.10 * speed * chance() + 0.8);
		// They bounce on the ground, or on what was touched when that is the ground.
		spark.normal = away.z > 0.7 ? away : Vec3{0.0, 0.0, 1.0};
		spark.ground = away.z > 0.7 ? dot(point, away) : point.z - 0.9;
		spark.life = 0.18 + 0.75 * square(chance());
		spark.size = 0.0010 + 0.0012 * chance();
		spark.heat = 0.5 + 0.8 * chance();
		spark.chance = chance();
		glow.add(spark);
	}
}

void RoadEffects::flash(const Vec3& mouth, const Vec3& way, const Vec3& carVelocity, Real strength)
{
	const Real power = saturate(strength);
	if (power < 0.05 || !isFinite(mouth)) return;
	const int number = 2 + static_cast<int>(3.0 * power);
	for (int i = 0; i < number; ++i)
	{
		Glow::Spark flame;
		flame.flame = true;
		flame.position = mouth + way * (0.05 * i);
		flame.velocity = carVelocity + way * (5.0 + 9.0 * power * chance()) + anyWay() * 0.6;
		flame.life = 0.045 + 0.05 * power * chance();
		flame.size = (0.09 + 0.20 * power) * (0.7 + 0.6 * chance());
		flame.heat = power * (0.6 + 0.6 * chance());
		flame.chance = chance();
		glow.add(flame);
	}
}
} // namespace corniche
