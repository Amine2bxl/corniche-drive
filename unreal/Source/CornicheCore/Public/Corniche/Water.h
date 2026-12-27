// What the sea does to a car that falls into it. The car floats at first, because the cabin is full of air; the water runs in through the gaps of the doors and the vents,
// gathers in the lower end, and the car goes down with the engine first. Crash tests with real cars show the same: G. McDonald and G. Giesbrecht, Vehicle submersion: a review of the problem,
// associated risks, and survival information, Aviation, Space, and Environmental Medicine 84 (2013): out of sight after one to four minutes, always with the engine end down, more and more upright.
// The body is cut into cells. Each of them knows how much of it keeps the water out for good, how much is air that the water replaces in time, and what it opposes to the flow.
#pragma once

#include "Corniche/VehicleSpec.h"

namespace corniche
{
/** Sea water, kg/m³. */
inline constexpr Real kSeaDensity = 1025.0;

/** The surface is flat and lies at the height zero: the host moves its own sea there. */
class CORNICHECORE_API Flotation
{
public:
	static constexpr int kLong = 8;
	static constexpr int kWide = 3;
	static constexpr int kHigh = 4;
	static constexpr std::size_t kCells = static_cast<std::size_t>(kLong * kWide * kHigh + kWheels);

	void setup(const VehicleSpec& spec);
	/** The car is put on the road again, dry. */
	void reset();

	/** Once per tick: how the car lies in the water, what runs in or out, where it gathers. `position` is the centre of mass. False while the sea does nothing to the car. */
	bool update(const Vec3& position, const Quat& rotation, Real dt);

	struct Load
	{
		Vec3 force{}, moment{};      // N and Nm, world axes, about the centre of mass
		Real power = 0.0;            // W that the car loses to the water
	};
	/** At every sub-step, after `update`. */
	Load load(const Vec3& position, const Quat& rotation, const Vec3& velocity, const Vec3& angularVelocity) const;
	/** How many times heavier the car is to move along its own axes, and to turn about them, with the water that it holds and the water that it pushes along. */
	const Vec3& heavier() const { return massTimes; }
	const Vec3& stiffer() const { return inertiaTimes; }

	/** Share of the body below the surface. */
	Real under() const { return underShare; }
	/** Share of the cabin that is full of water. */
	Real inside() const { return hold > 0.0 ? water / hold : 0.0; }
	/** The engine has swallowed water: it does not run again before the car is dry. */
	bool drowned() const { return choked; }

	/** m³ of water that the whole body can keep out, and that it holds now. */
	Real displacement() const { return solids + hold; }
	Real held() const { return water; }

private:
	struct Cell
	{
		Vec3 centre{};               // from the centre of mass, car axes
		Real solid = 0.0, air = 0.0; // m³
		Real body = 0.0;             // share of the volume inside the hull that lies in this cell
		Vec3 area{};                 // m² that it opposes to a flow along each axis
	};
	Real soaked(Real height) const { return saturate(0.5 - height / reach); }
	void findReach(const Vec3& up);

	std::array<Cell, kCells> cells{};
	std::array<Real, kCells> flooded{}; // share of the air of each cell that has gone
	std::array<Vec3, 4> gaps{};      // where the water gets in: low and high, on both sides
	Vec3 step{};                     // size of a cell
	Vec3 inlet{};
	Vec3 inertia{1.0, 1.0, 1.0}, massTimes{1.0, 1.0, 1.0}, inertiaTimes{1.0, 1.0, 1.0};
	Vec3 low{}, high{};              // corners of the body
	Real mass = 1.0, solids = 0.0, hold = 0.0, hull = 0.0, gapArea = 0.0;
	Real reach = 0.3;                // height of a cell as it lies in the world now
	Real water = 0.0, underShare = 0.0, gulp = 0.0;
	bool choked = false;
};
} // namespace corniche
