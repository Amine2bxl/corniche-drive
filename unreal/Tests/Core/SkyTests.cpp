#include "Check.h"
#include "Corniche/Sky.h"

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

TEST("the stars stand where the catalogue and the clock put them")
{
	const Real year = monacoTime(2027, 1, 1, 0.0);
	// The pole star goes around the pole of the sky at 0.63 degree, and the pole stands as high as Monaco is north.
	Real lowest = 90.0, highest = 0.0;
	for (Real h = 0.0; h < 24.0; h += 0.25)
	{
		const Vec3 polaris = starAt(37.95, 89.264, year + 3600.0 * h);
		const Real high = std::asin(polaris.z) / kDeg;
		lowest = std::min(lowest, high);
		highest = std::max(highest, high);
		EXPECT(polaris.y > 0.70 && std::abs(std::atan2(polaris.x, polaris.y)) < 0.02);
	}
	EXPECT_NEAR(0.5 * (lowest + highest), kLatitude, 0.02);
	EXPECT_NEAR(0.5 * (highest - lowest), 0.62, 0.03);
	// Sirius crosses the south a little after midnight on New Year's night, 29.5 degrees high.
	Real best = 0.0, when = 0.0;
	for (Real h = -6.0; h < 6.0; h += 0.01)
	{
		const Vec3 sirius = starAt(101.287, -16.716, year + 3600.0 * h);
		if (sirius.z > best) { best = sirius.z; when = h; }
	}
	SHOW("Sirius: %.2f degrees high at %.2f h, Polaris %.2f to %.2f", std::asin(best) / kDeg, when, lowest, highest);
	EXPECT_NEAR(std::asin(best) / kDeg, 90.0 - kLatitude - 16.74, 0.05);
	EXPECT_NEAR(when, 0.60, 0.05);
	EXPECT_NEAR(starAt(101.287, -16.716, year + 3600.0 * when).x, 0.0, 0.003);
	// It rises in the east: two hours earlier it stands to the left of the south.
	EXPECT(starAt(101.287, -16.716, year + 3600.0 * (when - 2.0)).x > 0.3);
	// At the equinox of March the sun stands on the spring point, which has moved by a third of a degree since the year 2000.
	const Real equinox = 1774017960.0; // 20 March 2026, 14:46 UTC
	EXPECT_NEAR(std::acos(dot(sunAt(equinox).direction, starAt(0.0, 0.0, equinox))) / kDeg, 0.366, 0.03);
	const SkyState sky = skyAt(equinox, WeatherState{});
	EXPECT_NEAR(dot(sky.pole, sky.spring), 0.0, 1e-9);
	EXPECT_NEAR(length(sky.pole), 1.0, 1e-9);
	EXPECT_NEAR(dot(sky.moonNorth, sky.moon.direction), 0.0, 1e-9);
	EXPECT(sky.moonNorth.z > 0.2 || sky.moonNorth.y > 0.2);
}

TEST("light of the sun: a clear noon, the last light on the clouds, and what a covered sky lets through")
{
	WeatherModel clear, covered, storm;
	clear.settle(usualWeather(0.0, 0.15), 1.0);
	covered.settle(usualWeather(0.0, 1.0), 1.0);
	storm.settle(usualWeather(15.0, 0.0), 1.0); // the rain brings the clouds
	const Real noon = monacoTime(2026, 6, 21, 13.53), winter = monacoTime(2026, 12, 21, 12.5);
	const SkyState summer = skyAt(noon, clear.state()), closed = skyAt(noon, covered.state()), dark = skyAt(noon, storm.state());
	const Vec3 ground = kSunLux * sunlight(10.0, summer.sun.direction.z, summer.haze);
	const auto below = [](const SkyState& s) { return s.sunLow.y * s.sun.direction.z * s.through; };
	SHOW("noon of June: %.0f klux facing the sun, haze %.1f; covered %.1f klux, storm %.1f klux; base %.0f, %.0f, %.0f m", ground.y / 1000.0, summer.haze, below(closed) / 1000.0, below(dark) / 1000.0, summer.base, closed.base, dark.base);
	EXPECT(ground.y > 92000.0 && ground.y < 110000.0);
	EXPECT(summer.sunLow.y > ground.y && summer.sunHigh.y > summer.sunLow.y && summer.sunHigh.y < kSunLux);
	EXPECT(summer.base > 900.0 && summer.base < 1500.0);
	EXPECT(summer.open > 0.8 && closed.open < 0.3 && closed.cover > 1.3 && dark.cover > 1.3);
	EXPECT(below(closed) > 12000.0 && below(closed) < 30000.0);
	EXPECT(below(dark) > 2000.0 && below(dark) < 8000.0);
	EXPECT(below(skyAt(winter, storm.state())) > 900.0);
	EXPECT(dark.base < closed.base && dark.thick > closed.thick);
	// A mean sky of that light, and a horizon a little under half as bright.
	EXPECT_NEAR(dark.grey.y * kPi / below(dark), 0.43 * 1.13, 0.03);
	// The haze of a fair day belongs to the air that the sun shines on; rain has a fog of its own.
	EXPECT_NEAR(summer.fog, 0.0, 1e-12);
	EXPECT_NEAR(closed.fog, covered.state().haze, 1e-9);
	EXPECT(dark.fog > 5.0 * closed.fog && dark.fog < 5.0);
	EXPECT(summer.strength == 1.0 && summer.closed == 0.0 && summer.air > 0.8);
	EXPECT(closed.strength < 0.03 && closed.strength > 0.01 && closed.closed == 1.0 && closed.air < 0.03);
	EXPECT(skylight(0.0) > 400.0 && skylight(0.0) < 1000.0 && skylight(-6.0 * kDeg) > 2.0 && skylight(-6.0 * kDeg) < 5.0 && skylight(1.0) < 20000.0);
	// Evening: red on the ground, then only on the clouds, then only on the ice.
	EXPECT(sunlight(10.0, 0.02, 9.0).x > 4.0 * sunlight(10.0, 0.02, 9.0).z);
	EXPECT(length(sunlight(10.0, std::sin(-0.8 * kDeg), 9.0)) == 0.0);
	const Vec3 low = sunlight(2000.0, std::sin(-0.8 * kDeg), 9.0), high = sunlight(9000.0, std::sin(-2.0 * kDeg), 9.0);
	SHOW("after sunset: %.1f %% of the red on the low clouds, %.1f %% on the ice, %.2f %% and %.2f %% of the blue", 100.0 * low.x, 100.0 * high.x, 100.0 * low.z, 100.0 * high.z);
	EXPECT(low.x > 0.01 && low.x > 50.0 * low.z);
	EXPECT(length(sunlight(2000.0, std::sin(-2.0 * kDeg), 9.0)) == 0.0);
	EXPECT(high.x > 0.01 && high.x > 10.0 * high.z);
	EXPECT(length(sunlight(9000.0, std::sin(-4.0 * kDeg), 9.0)) == 0.0);
}

TEST("light of the moon by its phase, and clouds that go with the wind")
{
	EXPECT_NEAR(moonshine(1.0), 1.0, 1e-9);
	EXPECT_NEAR(moonshine(0.5), 0.091, 0.005);
	EXPECT(moonshine(0.1) < 0.012 && moonshine(0.1) > 0.001);
	const SkyState full = skyAt(1793052000.0, WeatherState{}); // 26 October 2026, 57 degrees high
	SHOW("full moon: %.2f lux as felt, disc %.0f cd/m2", full.moonLight, full.moonDisc);
	EXPECT(full.moonLight / kNightEye > 0.15 && full.moonLight / kNightEye < kMoonLux);
	EXPECT(full.moonDisc > 2500.0 && full.moonDisc < 5000.0);
	EXPECT(full.night == 1.0 && length(full.sunHigh) == 0.0);
	EXPECT(skyAt(1782041520.0, WeatherState{}).moonLight == 0.0);

	WeatherOrder order;
	order.wind = 10.0;
	order.windFrom = 0.5 * kPi; // from the north
	WeatherModel once, often;
	once.settle(order, 0.5);
	often.settle(order, 0.5);
	once.update(order, 0.5, 60.0);
	for (int i = 0; i < 6000; ++i) often.update(order, 0.5, 0.01);
	EXPECT_NEAR(once.state().lowDrift.y, -960.0, 1.0);
	EXPECT_NEAR(often.state().lowDrift.y, once.state().lowDrift.y, 1.0);
	EXPECT_NEAR(often.state().highDrift.x, once.state().highDrift.x, 1.0);
	EXPECT(once.state().highDrift.x > 1000.0);
}
