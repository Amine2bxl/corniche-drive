// What driving leaves in the air and on the road: tyre smoke, spray, dust, rubber marks, sparks, flames of the exhaust.
// Each of them follows from what the simulation says about a tyre or an impact, never from a button. The result is a list of small rectangles that the host draws: no texture, no engine type, no allocation.
// Game thread, once per picture. The amounts and the movements do not depend on how many pictures there are in a second.
#pragma once

#include "Corniche/PoseHistory.h"

namespace corniche
{
/** A rectangle in the world, as the host draws it. Its front looks against along x across: at the eye for what hangs in the air, up for a mark on the road. */
struct Sprite
{
	Vec3 centre{}, along{}, across{};        // metres; the last two go from the centre to the middle of an edge and are square to each other
	std::array<float, 4> colour{};           // puffs: colour of the matter and optical depth; glow: light, in thousands of cd/m²; marks: darkness at both ends, then 1 on soft ground
	std::array<float, 4> more{};             // chance from 0 to 1, then: puffs: age from 0 to 1, kind, metres across; glow: age, 1 for a flame; marks: nothing, length, metres since the mark began
};

enum class PuffKind : unsigned char { Smoke, Spray, Dust, Water, Count };

/** Smoke, spray or dust that hangs in the air, and water that is thrown up and falls back: soft balls that slow down, spread and thin out. */
class CORNICHECORE_API Puffs
{
public:
	static constexpr std::size_t kCapacity = 640;

	struct Puff
	{
		Vec3 position{}, velocity{};
		Vec3 stretch{};                  // metres, half of the way between two puffs of the same tyre when it was born
		Vec3 normal{0.0, 0.0, 1.0};      // ground below, so that nothing sinks into the road
		Real ground = 0.0;
		Real age = 0.0, life = 0.0;      // seconds
		Real born = 0.3, growth = 0.6;   // metres across at first, then metres per square root of a second
		Real matter = 0.0;               // optical depth times area, m²: stays the same while the puff spreads
		Real chance = 0.0;
		PuffKind kind = PuffKind::Smoke;

		Real size() const { return std::sqrt(square(born) + square(growth) * age); }
		/** Share of its matter that can still be seen. */
		Real presence() const { return smoothStep(0.0, 0.05, age) * (1.0 - smoothStep(0.35 * life, life, age)); }
	};

	void clear() { count = 0; }
	/** `late`: seconds since its birth, when it was born between two pictures. When there is no room the faintest one gives way. */
	void add(const Puff& puff, const Vec3& wind, Real late);
	void update(const Vec3& wind, Real dt);
	/** Rectangles that face the eye, the farthest first. Returns how many were written. */
	std::size_t draw(const Vec3& eye, Sprite* out, std::size_t most);

	std::size_t size() const { return count; }
	const Puff& puff(std::size_t i) const { return puffs[i]; }

private:
	static void move(Puff& puff, const Vec3& wind, Real dt);

	std::array<Puff, kCapacity> puffs;
	std::array<unsigned short, kCapacity> order{}; // from the last picture: hardly anything changes places between two of them
	std::size_t count = 0, ordered = 0;
};

/** Rubber on the road, and ruts beside it: a ribbon behind each tyre. The oldest pieces give way to new ones. */
class CORNICHECORE_API TyreMarks
{
public:
	static constexpr std::size_t kCapacity = 2400;

	void clear();
	/** The next pieces start afresh: the car has been put somewhere else. */
	void lift() { for (Pen& pen : pens) pen.down = false; }
	/** `darkness` from 0 to 1 under the tyre now; `width` in metres across the way it goes; `soft`: earth or gravel instead of a road. */
	void trace(int wheel, const Vec3& contact, const Vec3& normal, Real width, Real darkness, bool soft);

	std::size_t size() const { return used; }
	const Sprite& piece(std::size_t i) const { return pieces[i]; }
	/** Pieces that have changed since the last call, as [first, first + number) of a ring: hands them over once. */
	bool changed(std::size_t& first, std::size_t& number);

private:
	struct Pen
	{
		bool down = false, soft = false;
		std::size_t slot = 0;
		Vec3 from{}, way{};
		Real darkness = 0.0, run = 0.0;
	};
	void begin(Pen& pen, const Vec3& contact, Real darkness, Real run);
	void touch(std::size_t slot);

	std::array<Sprite, kCapacity> pieces;
	std::array<Pen, kWheels> pens;
	std::size_t next = 0, used = 0, dirtyCount = 0;
};

/** What shines by itself: hot chips of metal that fly, bounce and go out, and flames. */
class CORNICHECORE_API Glow
{
public:
	static constexpr std::size_t kCapacity = 224;

	struct Spark
	{
		Vec3 position{}, velocity{};
		Vec3 normal{0.0, 0.0, 1.0};
		Real ground = 0.0;
		Real age = 0.0, life = 0.0;
		Real size = 0.004;               // metres across
		Real heat = 1.0;                 // brightness at birth
		Real chance = 0.0;
		bool flame = false;
	};

	void clear() { count = 0; }
	void add(const Spark& spark);
	void update(Real dt);
	/** `shutter`: seconds that a picture of the camera lasts; a spark is as long as the way it covers meanwhile. */
	std::size_t draw(const Vec3& eye, const Vec3& eyeVelocity, Real shutter, Sprite* out, std::size_t most) const;
	/** All of it as one lamp for what stands around: candelas, and the point that they come from. */
	Real lamp(Vec3& place) const;
	std::size_t size() const { return count; }
	const Spark& spark(std::size_t i) const { return sparks[i]; }

private:
	std::array<Spark, kCapacity> sparks;
	std::size_t count = 0;
};

/** All of it for one car. A large object: keep it off the stack. */
class CORNICHECORE_API RoadEffects
{
public:
	void clear();
	/** After the car has been put somewhere else. What hangs in the air stays there. */
	void jump();
	/** Share of the puffs that are born, 0.2 to 1. Each of them then holds more, so that the cloud stays the same. */
	void setDetail(Real share) { detail = clampReal(share, 0.2, 1.0); }
	/** Once per picture, with the car as the picture shows it. */
	void update(const VehicleSpec& spec, const VisualState& shown, const Vec3& wind, Real dt);
	/** After `update`: a car that beats into the sea throws it up. `surface`: height of the sea, metres. */
	void splash(const VehicleSpec& spec, const VisualState& shown, Real surface, const Vec3& wind, Real dt);
	/** Metal that rubs against something hard. `sliding`: speed of the car along the surface, m/s; `impulse` in N s; `normal` points away from the obstacle. */
	void scrape(const Vec3& point, const Vec3& normal, const Vec3& sliding, Real impulse);
	/** Fuel that burns at the end of the exhaust. `way`: unit, out of the pipe; `strength` 0 to 1. */
	void flash(const Vec3& mouth, const Vec3& way, const Vec3& carVelocity, Real strength);

	Puffs& air() { return puffs; }
	TyreMarks& road() { return marks; }
	Glow& fire() { return glow; }
	const Puffs& air() const { return puffs; }
	const TyreMarks& road() const { return marks; }
	const Glow& fire() const { return glow; }

	/** Matter that a tyre sends into the air each second, m²: what the tests and the sound of the road can compare. */
	struct Output { Real smoke = 0.0, spray = 0.0, dust = 0.0, rubber = 0.0; };
	static Output outputOf(const TyreSpec& tyre, const VisualWheel& wheel, Real speed);

private:
	struct Source
	{
		bool known = false;
		Vec3 contact{};
		std::array<Real, static_cast<std::size_t>(PuffKind::Count)> owed{}; // puffs not yet born, as a share of one
	};
	Real chance();
	Vec3 anyWay();

	Puffs puffs;
	TyreMarks marks;
	Glow glow;
	std::array<Source, kWheels> sources;
	Real owedWater = 0.0;            // puffs of the sea not yet born
	Real detail = 1.0;
	unsigned dice = 0x9E3779B9u;
};
} // namespace corniche
