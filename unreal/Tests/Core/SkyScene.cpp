// Prints what the game would send to the sky at some hour under some weather, for the pictures of Pipeline/corniche_preview:
// sky_scene <month> <day> <hour> <cloud> <rain mm/h> <wind m/s> <seconds since the wind began> [elevation and azimuth of the sun, degrees, instead of those of that hour]
#include <cstdio>
#include <cstdlib>

#include "Corniche/Sky.h"

using namespace corniche;

int main(int argc, char** argv)
{
	if (argc != 8 && argc != 10) return std::fprintf(stderr, "sky_scene <month> <day> <hour> <cloud> <rain> <wind> <seconds> [elevation] [azimuth]\n"), 2;
	const auto number = [&](int at) { return std::atof(argv[at]); };
	const Real now = monacoTime(2026, std::atoi(argv[1]), std::atoi(argv[2]), number(3)), sun = argc == 10 ? kDeg * number(8) : sunAt(now).elevation;
	WeatherModel model;
	const WeatherOrder order = usualWeather(number(5), number(4), number(6));
	model.settle(order, sun);
	model.update(order, sun, number(7));
	SkyState sky = skyAt(now, model.state());
	if (argc == 10)
	{
		const Real azimuth = kDeg * number(9);
		sky.sun = {{std::cos(sun) * std::sin(azimuth), std::cos(sun) * std::cos(azimuth), std::sin(sun)}, sun, 1.0};
		lightUp(sky, model.state());
	}
	SkyVector vectors[kSkyVectors];
	describe(sky, model.state(), vectors);
	for (const SkyVector& v : vectors) std::printf("%s %.9g %.9g %.9g %.9g\n", v.name, v.value[0], v.value[1], v.value[2], v.value[3]);
	std::printf("Weather %.6g %.6g %.6g %.6g\n", model.state().wetness, saturate(model.state().puddle / 9.0), saturate(model.state().rain / 25.0), sky.night);
	// What ACornicheSky sets besides: light of the fog and what it takes per kilometre at the sea; how closed the sky is, how much of the air is in the sun, light of the moon outside the air.
	std::printf("Grey %.6g %.6g %.6g %.6g\n", sky.grey.x, sky.grey.y, sky.grey.z, sky.fog);
	std::printf("Share %.6g %.6g %.6g 0\n", sky.closed, sky.air, kMoonLux * kNightEye * moonshine(sky.moon.lit));
	return 0;
}
