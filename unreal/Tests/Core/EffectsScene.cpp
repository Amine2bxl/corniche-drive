// Writes what a few seconds of driving leave in the air and on the road, for the check pictures: effects_scene <file> <scene> <eye x> <eye y> <eye z>
// The eye is given and everything is written in the axes of the car at the end (x forwards, y left, z up, from the point of the road between the axles). Rows of 18 float32: which shape (0 puff, 1 mark, 2 glow),
// centre, along, across, the two groups of four numbers of a Sprite. Pipeline/corniche_preview draws them with the materials of the game.
#include "Corniche/Effects.h"
#include "TestHost.h"

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <vector>

using namespace corniche;

int main(int count, char** words)
{
	if (count != 6) return std::puts("effects_scene <file> burnout|slide|wet|dust|sparks <eye x> <eye y> <eye z>"), 2;
	const char* scene = words[2];
	const auto is = [&](const char* name) { return std::strcmp(scene, name) == 0; };

	TestHost host(is("dust") ? makeRS6() : makeSVJ());
	host.ground = [&](const Vec3& p) {
		GroundSample g;
		g.hit = true;
		g.point = {p.x, p.y, 0.0};
		g.surface = is("dust") ? SurfaceKind::Gravel : SurfaceKind::Asphalt;
		g.waterMm = is("wet") ? 1.2 : 0.0;
		return g;
	};
	const Real speed = is("burnout") ? 0.0 : is("slide") ? 27.0 : is("wet") ? 33.0 : is("dust") ? 17.0 : 25.0;
	host.body = host.car.place({0, 0, 0}, {0, 0, 1}, 0.0, speed);
	host.controls.stability = StabilityMode::Off;
	host.car.setTyreTemperature(70.0);

	auto effects = std::make_unique<RoadEffects>();
	effects->clear();
	PoseHistory poses;
	const Vec3 wind = is("burnout") ? Vec3{-1.2, 1.4, 0.0} : Vec3{0.8, 1.2, 0.0};
	const Real picture = 1.0 / 60.0, seconds = is("burnout") ? 5.0 : is("slide") ? 1.7 : 2.2;
	VisualState shown;
	for (Real time = 0.0; time < seconds;)
	{
		time += picture;
		if (is("burnout"))
		{
			host.controls.throttle = 1.0;
			host.body.velocity.x = std::min(host.body.velocity.x, 0.6);     // brakes of the front axle hold the car
		}
		else if (is("slide"))
		{
			// Turned in with the handbrake, then held across the road with the steering and the throttle.
			const Vec3 going = shown.rotation.unrotate(shown.velocity);
			const Real aside = time > 0.1 ? std::atan2(going.y, std::max(1.0, going.x)) : 0.0;
			host.controls.steer = time < 0.35 ? 0.6 : clampReal(1.5 * aside - 0.35 * shown.angularVelocity.z, -1.0, 1.0);
			host.controls.handbrake = time < 0.45 ? 1.0 : 0.0;
			host.controls.throttle = time > 0.5 ? 0.85 : 0.0;
		}
		else host.controls.throttle = 0.35;
		while (host.time < time + host.tick)
		{
			poses.push(PoseHistory::capture(host.time, host.body, host.tele(), host.car.specification()));
			host.step();
		}
		if (!poses.sample(time, shown)) continue;
		if (is("sparks") && time > seconds - 0.45) effects->scrape(shown.position + shown.rotation.rotate({0.6, -1.05, 0.05}), {0.0, 1.0, 0.0}, shown.velocity, 260.0);
		if (is("sparks") && time > seconds - 0.05) effects->flash(shown.position + shown.rotation.rotate({-2.35, 0.12, 0.25}), shown.rotation.rotate({-1.0, 0.0, 0.05}), shown.velocity, 1.0);
		effects->update(host.car.specification(), shown, wind, picture);
	}

	// The point of the road between the axles, and the heading: what the game calls the place of the car.
	const Vec3 ahead = shown.rotation.rotate({1, 0, 0});
	const Real yaw = std::atan2(ahead.y, ahead.x), c = std::cos(yaw), s = std::sin(yaw);
	const Vec3 middle = shown.position - shown.rotation.rotate(centreOfMass(host.car.specification()));
	const Vec3 origin{middle.x, middle.y, 0.0};
	const Vec3 eye = Vec3{c * std::atof(words[3]) - s * std::atof(words[4]), s * std::atof(words[3]) + c * std::atof(words[4]), std::atof(words[5])} + origin;

	std::FILE* file = std::fopen(words[1], "wb");
	if (!file) return std::puts("the file cannot be written"), 1;
	const auto write = [&](float shape, const Sprite& one) {
		const auto turned = [&](const Vec3& v) { return Vec3{c * v.x + s * v.y, -s * v.x + c * v.y, v.z}; };
		const Vec3 at = turned(one.centre - origin), along = turned(one.along), across = turned(one.across);
		const float row[18] = {shape, static_cast<float>(at.x), static_cast<float>(at.y), static_cast<float>(at.z), static_cast<float>(along.x), static_cast<float>(along.y), static_cast<float>(along.z), static_cast<float>(across.x),
			static_cast<float>(across.y), static_cast<float>(across.z), one.colour[0], one.colour[1], one.colour[2], one.colour[3], one.more[0], one.more[1], one.more[2], one.more[3]};
		std::fwrite(row, sizeof(float), 18, file);
	};
	std::vector<Sprite> sprites(Puffs::kCapacity);
	const std::size_t puffs = effects->air().draw(eye, sprites.data(), sprites.size());
	for (std::size_t i = 0; i < puffs; ++i) write(0.0f, sprites[i]);
	for (std::size_t i = 0; i < effects->road().size(); ++i)
		if (length(effects->road().piece(i).along) > 0.0) write(1.0f, effects->road().piece(i));
	const std::size_t lights = effects->fire().draw(eye, shown.velocity, picture, sprites.data(), sprites.size());
	for (std::size_t i = 0; i < lights; ++i) write(2.0f, sprites[i]);
	// Their light on what stands around: the place, then the candelas.
	Sprite lamp;
	lamp.colour[0] = static_cast<float>(effects->fire().lamp(lamp.centre));
	if (lamp.colour[0] > 1.0f) write(3.0f, lamp);
	std::fclose(file);
	std::printf("%s: %zu puffs, %zu pieces of marks, %zu lights, car at %.0f km/h, %.0f degrees of steering\n", scene, puffs, effects->road().size(), lights, 3.6 * length(shown.velocity), 57.3 * shown.wheels[0].steer);
	return 0;
}
