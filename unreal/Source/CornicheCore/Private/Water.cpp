#include "Corniche/Water.h"

namespace corniche
{
namespace
{
/** What a body opposes to the flow along its length, its width and its height: the figures for blunt boxes. */
constexpr Vec3 kDrag{0.70, 1.10, 1.20};
/** A body that bobs also sends waves away: what this takes from a slow movement, as if the water always ran past it at this speed, m/s. */
constexpr Real kWaves = 0.6;
/** Water that moves along with the body, as a share of what the body displaces: next to nothing lengthways, as much as the body itself up and down. */
constexpr Vec3 kPushed{0.08, 0.45, 0.90};
/** Water squeezes through a gap: the jet is narrower than the hole. */
constexpr Real kJet = 0.6;

constexpr std::size_t cellAt(int i, int j, int k) { return static_cast<std::size_t>((i * Flotation::kWide + j) * Flotation::kHigh + k); }
constexpr bool holds(const Block& block, const Vec3& p) { return p.x >= block.low.x && p.x <= block.high.x && p.y >= block.low.y && p.y <= block.high.y && p.z >= block.low.z && p.z <= block.high.z; }
} // namespace

void Flotation::setup(const VehicleSpec& spec)
{
	const Vec3 centre = {-0.5 * (spec.axles[0].x + spec.axles[1].x), 0.0, spec.cgHeight}; // from the point of the road between the axles
	mass = spec.mass;
	inertia = spec.inertia;
	hold = spec.water.air;
	gapArea = spec.water.gaps;
	Block whole = spec.hull[0];
	for (const Block& block : spec.hull)
	{
		whole.low = {std::min(whole.low.x, block.low.x), std::min(whole.low.y, block.low.y), std::min(whole.low.z, block.low.z)};
		whole.high = {std::max(whole.high.x, block.high.x), std::max(whole.high.y, block.high.y), std::max(whole.high.z, block.high.z)};
	}
	const Vec3 size = whole.high - whole.low;
	step = {size.x / kLong, size.y / kWide, size.z / kHigh};
	low = whole.low - centre;
	high = whole.high - centre;

	// Share of each cell that lies inside the body, and inside the cabin, from points spread over it.
	constexpr int kPoints = 6;
	std::array<Real, kCells> inHull{}, inHold{};
	Real hullSum = 0.0, holdSum = 0.0;
	for (int i = 0; i < kLong; ++i)
		for (int j = 0; j < kWide; ++j)
			for (int k = 0; k < kHigh; ++k)
			{
				const std::size_t n = cellAt(i, j, k);
				const Vec3 corner = whole.low + Vec3{i * step.x, j * step.y, k * step.z};
				for (int a = 0; a < kPoints * kPoints * kPoints; ++a)
				{
					const Vec3 p = corner + Vec3{(a % kPoints + 0.5) / kPoints * step.x, (a / kPoints % kPoints + 0.5) / kPoints * step.y, (a / (kPoints * kPoints) + 0.5) / kPoints * step.z};
					bool body = false;
					for (const Block& block : spec.hull) body = body || holds(block, p);
					inHull[n] += body ? 1.0 : 0.0;
					inHold[n] += body && holds(spec.water.hold, p) ? 1.0 : 0.0;
				}
				hullSum += inHull[n];
				holdSum += inHold[n];
				cells[n].centre = corner + step * 0.5 - centre;
			}
	const Real point = step.x * step.y * step.z / (kPoints * kPoints * kPoints);
	hull = hullSum * point;
	for (std::size_t n = 0; n < kCells - kWheels; ++n)
	{
		cells[n].solid = spec.water.solids * inHull[n] / hullSum;
		cells[n].air = hold * inHold[n] / std::max(1.0, holdSum);
		cells[n].body = inHull[n] / hullSum;
	}

	// Seen from the front, the side or above, each line of cells opposes its fullest section to the flow, shared out along the line.
	const auto spread = [&](int count, Real face, Real Vec3::*axis, const auto& at) {
		Real fullest = 0.0, sum = 0.0;
		for (int i = 0; i < count; ++i) { fullest = std::max(fullest, inHull[at(i)]); sum += inHull[at(i)]; }
		if (sum <= 0.0) return;
		for (int i = 0; i < count; ++i) cells[at(i)].area.*axis = face * fullest / (kPoints * kPoints * kPoints) * inHull[at(i)] / sum;
	};
	for (int j = 0; j < kWide; ++j) for (int k = 0; k < kHigh; ++k) spread(kLong, step.y * step.z, &Vec3::x, [&](int i) { return cellAt(i, j, k); });
	for (int i = 0; i < kLong; ++i) for (int k = 0; k < kHigh; ++k) spread(kWide, step.x * step.z, &Vec3::y, [&](int j) { return cellAt(i, j, k); });
	for (int i = 0; i < kLong; ++i) for (int j = 0; j < kWide; ++j) spread(kHigh, step.x * step.y, &Vec3::z, [&](int k) { return cellAt(i, j, k); });

	// Four tyres full of air, which no water enters.
	solids = spec.water.solids;
	for (int wheel = 0; wheel < kWheels; ++wheel)
	{
		const AxleSpec& axle = spec.axleOf(wheel);
		Cell& cell = cells[kCells - kWheels + static_cast<std::size_t>(wheel)];
		cell = Cell();
		cell.centre = {axle.x, sideOf(wheel) * 0.5 * axle.track, axle.tyre.radius - spec.cgHeight};
		cell.solid = kPi * (square(axle.tyre.radius) - square(axle.tyre.radius - axle.tyre.sidewall)) * axle.tyre.width;
		solids += cell.solid;
	}

	const Block& room = spec.water.hold;
	for (std::size_t n = 0; n < gaps.size(); ++n) gaps[n] = Vec3{mix(room.low.x, room.high.x, 0.8), n % 2 ? room.low.y : room.high.y, n < 2 ? room.low.z + 0.10 : room.high.z - 0.15} - centre;
	inlet = spec.water.intake - centre;
	reset();
}

void Flotation::reset()
{
	flooded.fill(0.0);
	water = underShare = gulp = 0.0;
	massTimes = inertiaTimes = {1.0, 1.0, 1.0};
	choked = false;
}

void Flotation::findReach(const Vec3& up) { reach = std::max(0.05, std::abs(up.x) * step.x + std::abs(up.y) * step.y + std::abs(up.z) * step.z); }

bool Flotation::update(const Vec3& position, const Quat& rotation, Real dt)
{
	const Vec3 up = rotation.unrotate({0.0, 0.0, 1.0}); // the vertical, in the axes of the car
	const Real lowest = position.z + std::min(up.x * low.x, up.x * high.x) + std::min(up.y * low.y, up.y * high.y) + std::min(up.z * low.z, up.z * high.z);
	if (lowest > 0.0 && water <= 0.0)
	{
		underShare = gulp = 0.0;
		massTimes = inertiaTimes = {1.0, 1.0, 1.0};
		return false;
	}
	findReach(up);

	std::array<Real, kCells> heights;
	Real bottom = 1e9, top = -1e9;
	underShare = 0.0;
	for (std::size_t n = 0; n < kCells; ++n)
	{
		heights[n] = position.z + dot(up, cells[n].centre);
		underShare += cells[n].body * soaked(heights[n]);
		if (cells[n].air <= 0.0) continue;
		bottom = std::min(bottom, heights[n]);
		top = std::max(top, heights[n]);
	}

	// The water inside lies flat. Its level is the one that leaves room for as much as has come in.
	Real level = bottom - 0.5 * reach;
	if (water > 0.0)
	{
		Real below = level, above = top + 0.5 * reach;
		for (int turn = 0; turn < 24; ++turn)
		{
			level = 0.5 * (below + above);
			Real room = 0.0;
			for (std::size_t n = 0; n < kCells; ++n) room += cells[n].air * saturate(0.5 + (level - heights[n]) / reach);
			(room < water ? below : above) = level;
		}
	}
	for (std::size_t n = 0; n < kCells; ++n) flooded[n] = water > 0.0 ? saturate(0.5 + (level - heights[n]) / reach) : 0.0;

	// It runs through each gap towards the lower of the two levels, faster when they are further apart.
	Real flow = 0.0;
	for (std::size_t n = 0; n < gaps.size(); ++n)
	{
		const Real height = position.z + dot(up, gaps[n]);
		const Real head = std::max(0.0, -height) - (water > 0.0 ? std::max(0.0, level - height) : 0.0);
		flow += kJet * gapArea * (n < 2 ? 0.35 : 0.15) * signOf(head) * std::sqrt(2.0 * kGravity * std::abs(head));
	}
	water = clampReal(water + flow * dt, 0.0, hold);

	// A splash does not stop an engine, a mouthful does.
	const bool swallows = position.z + dot(up, inlet) < 0.0;
	gulp = swallows ? gulp + dt : std::max(0.0, gulp - dt);
	choked = choked || gulp > 0.12;

	const Real pushed = kSeaDensity * hull * underShare, carried = kSeaDensity * water;
	massTimes = {1.0 + (kPushed.x * pushed + carried) / mass, 1.0 + (kPushed.y * pushed + carried) / mass, 1.0 + (kPushed.z * pushed + carried) / mass};
	const Real longways = square(high.x - low.x) / 12.0, sideways = square(high.y - low.y) / 12.0;
	inertiaTimes = {1.0 + (kPushed.z * pushed + 0.5 * carried) * sideways / inertia.x, 1.0 + (kPushed.z * pushed + 0.5 * carried) * longways / inertia.y, 1.0 + (kPushed.y * pushed + 0.5 * carried) * longways / inertia.z};
	return true;
}

Flotation::Load Flotation::load(const Vec3& position, const Quat& rotation, const Vec3& velocity, const Vec3& angularVelocity) const
{
	const Vec3 up = rotation.unrotate({0.0, 0.0, 1.0}), going = rotation.unrotate(velocity), turning = rotation.unrotate(angularVelocity);
	const auto against = [](Real speed, Real area, Real shape) { return -0.5 * kSeaDensity * shape * area * (std::abs(speed) + kWaves) * speed; };
	Vec3 force{}, moment{};
	Real power = 0.0;
	for (std::size_t n = 0; n < kCells; ++n)
	{
		const Cell& cell = cells[n];
		const Real share = soaked(position.z + dot(up, cell.centre));
		// Archimedes: the sea carries the whole space that the cell takes below the surface; the water that has come in weighs what it weighs.
		Vec3 onCell = up * (kSeaDensity * kGravity * (share * (cell.solid + cell.air) - flooded[n] * cell.air));
		if (share > 0.0)
		{
			const Vec3 speed = going + cross(turning, cell.centre);
			const Vec3 drag{share * against(speed.x, cell.area.x, kDrag.x), share * against(speed.y, cell.area.y, kDrag.y), share * against(speed.z, cell.area.z, kDrag.z)};
			power -= dot(drag, speed);
			onCell += drag;
		}
		force += onCell;
		moment += cross(cell.centre, onCell);
	}
	Load out;
	out.force = rotation.rotate(force);
	out.moment = rotation.rotate(moment);
	out.power = power;
	return out;
}
} // namespace corniche
