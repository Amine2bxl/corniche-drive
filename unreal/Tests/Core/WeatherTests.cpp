#include "Check.h"
#include "Corniche/Weather.h"

using namespace corniche;

TEST("sun and moon stand where the almanac puts them over Monaco")
{
	// Reference: PyEphem 4.2.1, without refraction. Unix time, azimuth from the north through the east and elevation of the sun, then of the moon, lit share of the moon.
	const Real table[][6] = {
		{1782041520.0, 179.912, 69.697, 93.69, 3.15, 0.456},    // 21 June 2026, 11:32 UTC, noon by the sun
		{1782066600.0, 296.639, 6.288, 203.21, 41.48, 0.486},   // the same evening
		{1797852480.0, 179.907, 22.821, 37.31, -14.35, 0.901},  // 21 December 2026, noon
		{1773986400.0, 93.942, 3.899, 78.30, -0.31, 0.019},     // 20 March 2026, morning
		{1793052000.0, 327.142, -55.084, 127.56, 57.32, 0.991}, // 26 October 2026, full moon
		{1799121600.0, 91.356, -32.409, 115.53, -13.89, 0.065}, // 5 January 2027, before dawn
		{1913043600.0, 274.278, 15.769, 64.21, -23.60, 0.937},  // 15 August 2030, afternoon
	};
	Real worstSun = 0.0, worstMoon = 0.0;
	for (const auto& row : table)
	{
		const auto toward = [](Real azimuth, Real elevation) { return Vec3{std::sin(kDeg * azimuth) * std::cos(kDeg * elevation), std::cos(kDeg * azimuth) * std::cos(kDeg * elevation), std::sin(kDeg * elevation)}; };
		const SkyBody sun = sunAt(row[0]), moon = moonAt(row[0]);
		worstSun = std::max(worstSun, length(sun.direction - toward(row[1], row[2])) / kDeg);
		worstMoon = std::max(worstMoon, length(moon.direction - toward(row[3], row[4])) / kDeg);
		EXPECT_NEAR(moon.lit, row[5], 0.02);
	}
	SHOW("largest error: sun %.3f degree, moon %.2f degree", worstSun, worstMoon);
	EXPECT(worstSun < 0.03);
	EXPECT(worstMoon < 0.5);
	EXPECT_NEAR(monacoTime(2026, 6, 21, 13.5), 1782041400.0, 0.5);  // 11:30 UTC, summer
	EXPECT_NEAR(monacoTime(2026, 12, 21, 12.5), 1797852600.0, 0.5); // 11:30 UTC, winter
}

TEST("water on the road: more rain more water, it dries slowly, and the step size does not matter")
{
	EXPECT(WeatherModel::steadyFilm(0.0) == 0.0);
	EXPECT(WeatherModel::steadyFilm(5.0) > 0.4 && WeatherModel::steadyFilm(5.0) < 1.1);
	EXPECT(WeatherModel::steadyFilm(50.0) > 1.2 && WeatherModel::steadyFilm(50.0) < 3.0);
	Real before = 0.0;
	for (Real rain = 0.1; rain < 80.0; rain *= 1.3) { const Real film = WeatherModel::steadyFilm(rain); EXPECT(film > before); before = film; }

	WeatherOrder wet, dry;
	wet.rain = 12.0;
	wet.cloud = 1.0;
	WeatherModel slow, quick;
	slow.settle(dry, 0.6);
	quick.settle(dry, 0.6);
	EXPECT(slow.state().wetness == 0.0 && slow.state().roadTemperature > slow.state().airTemperature + 8.0);
	const auto run = [&](const WeatherOrder& order, Real seconds) {
		for (Real t = 0.0; t < seconds - 1e-9; t += 0.1) slow.update(order, 0.6, 0.1);
		for (Real t = 0.0; t < seconds - 1e-9; t += 1.0 / 160.0) quick.update(order, 0.6, 1.0 / 160.0);
		EXPECT_NEAR(slow.state().film, quick.state().film, 0.005);
		EXPECT_NEAR(slow.state().puddle, quick.state().puddle, 0.03);
	};
	run(wet, 60.0);
	const WeatherState soaked = slow.state();
	EXPECT(soaked.wetness == 1.0 && soaked.film > 0.15 && soaked.film < 12.0 / 60.0); // a minute of rain is all the water there is
	EXPECT(soaked.puddle > 0.6);
	EXPECT(soaked.mist > 0.8); // the end of the bay disappears
	run(wet, 900.0);
	EXPECT_NEAR(slow.state().film, WeatherModel::steadyFilm(12.0), 0.02);
	EXPECT_NEAR(slow.state().puddle, 9.0, 0.3);
	run(dry, 120.0);
	EXPECT(slow.state().rain == 0.0 && slow.state().wetness > 0.5); // two minutes later the road still shines
	run(dry, 1800.0);
	EXPECT(slow.state().wetness == 0.0 && slow.state().film < 1e-6);
}
