#include "Corniche/Sky.h"

namespace corniche
{
namespace
{
Real turns(Real degrees) { return kDeg * std::fmod(degrees, 360.0); }

/** From a direction among the stars (x towards the spring point of the day, z towards the pole) to one over the horizon. `days` since noon UTC of 1 January 2000. */
Vec3 overHorizon(const Vec3& star, Real days, Real latitude, Real longitude)
{
	const Real sidereal = turns(280.46061837 + 360.98564736629 * days + longitude), lat = kDeg * latitude;
	const Real south = star.x * std::cos(sidereal) + star.y * std::sin(sidereal), west = star.x * std::sin(sidereal) - star.y * std::cos(sidereal);
	return {-west, std::cos(lat) * star.z - std::sin(lat) * south, std::sin(lat) * star.z + std::cos(lat) * south};
}

/** The axis of the Earth wanders: from the frame of the year 2000 to that of the day. */
Vec3 ofTheDay(const Vec3& star, Real days)
{
	const Real t = days / 36525.0, first = kDeg * 0.6406161 * t, tilt = kDeg * 0.5567530 * t;
	const Real x = star.x * std::cos(first) - star.y * std::sin(first), y = star.x * std::sin(first) + star.y * std::cos(first);
	const Real across = x * std::cos(tilt) - star.z * std::sin(tilt);
	return {across * std::cos(first) - y * std::sin(first), across * std::sin(first) + y * std::cos(first), x * std::sin(tilt) + star.z * std::cos(tilt)};
}

struct Ecliptic { Real longitude = 0.0, latitude = 0.0; };

Ecliptic sunAmongStars(Real days)
{
	const Real anomaly = turns(357.529 + 0.98560028 * days);
	return {turns(280.459 + 0.98564736 * days) + kDeg * (1.915 * std::sin(anomaly) + 0.020 * std::sin(2.0 * anomaly)), 0.0};
}

Ecliptic moonAmongStars(Real days)
{
	const Real t = days / 36525.0;
	const auto wave = [t](Real size, Real start, Real speed) { return size * std::sin(turns(start + speed * t)); };
	return {turns(218.32 + 481267.881 * t + wave(6.29, 135.0, 477198.87) - wave(1.27, 259.3, -413335.36) + wave(0.66, 235.7, 890534.22) + wave(0.21, 269.9, 954397.74) - wave(0.19, 357.5, 35999.05)
		- wave(0.11, 186.5, 966404.03)),
		kDeg * (wave(5.13, 93.3, 483202.02) + wave(0.28, 228.2, 960400.89) - wave(0.28, 318.3, 6003.15) - wave(0.17, 217.6, -407332.21))};
}

SkyBody place(const Ecliptic& e, Real days, Real latitude, Real longitude)
{
	const Real tilt = kDeg * (23.439 - 0.00000036 * days);
	const Real x = std::cos(e.latitude) * std::cos(e.longitude), y = std::cos(e.latitude) * std::sin(e.longitude), z = std::sin(e.latitude);
	SkyBody body;
	body.direction = overHorizon({x, y * std::cos(tilt) - z * std::sin(tilt), z * std::cos(tilt) + y * std::sin(tilt)}, days, latitude, longitude);
	body.elevation = std::asin(clampReal(body.direction.z, -1.0, 1.0));
	return body;
}

Real daysSince2000(Real unixSeconds) { return unixSeconds / 86400.0 - 10957.5; }

/** Days from 1 January 1970 to a date of the present calendar. */
int civilDays(int year, int month, int day)
{
	const int y = month <= 2 ? year - 1 : year, era = y / 400, ofEra = y - era * 400;
	const int ofYear = (153 * (month + (month > 2 ? -3 : 9)) + 2) / 5 + day - 1;
	return era * 146097 + ofEra * 365 + ofEra / 4 - ofEra / 100 + ofYear - 719468;
}
int lastSunday(int year, int month)
{
	const int last = civilDays(year, month, 31); // March and October have 31 days
	return last - (last + 4) % 7;                // 1 January 1970 was a Thursday
}
} // namespace

SkyBody sunAt(Real unixSeconds, Real latitude, Real longitude)
{
	const Real days = daysSince2000(unixSeconds);
	return place(sunAmongStars(days), days, latitude, longitude);
}

SkyBody moonAt(Real unixSeconds, Real latitude, Real longitude)
{
	const Real days = daysSince2000(unixSeconds);
	const Ecliptic moon = moonAmongStars(days), sun = sunAmongStars(days);
	SkyBody body = place(moon, days, latitude, longitude);
	// Seen from the ground and not from the centre of the Earth it stands up to one degree lower.
	const Real lower = kDeg * 0.95 * std::cos(body.elevation), flat = std::hypot(body.direction.x, body.direction.y);
	body.elevation -= lower;
	if (flat > 1e-6)
	{
		const Real k = std::cos(body.elevation) / flat;
		body.direction = {body.direction.x * k, body.direction.y * k, std::sin(body.elevation)};
	}
	body.lit = 0.5 * (1.0 - std::cos(moon.latitude) * std::cos(moon.longitude - sun.longitude));
	return body;
}

Real monacoTime(int year, int month, int day, Real hour)
{
	const Real utc = 86400.0 * civilDays(year, month, day) + 3600.0 * (hour - 1.0);
	const Real begins = 86400.0 * lastSunday(year, 3) + 3600.0, ends = 86400.0 * lastSunday(year, 10) + 3600.0;
	return utc >= begins && utc < ends ? utc - 3600.0 : utc;
}

Vec3 starAt(Real rightAscension, Real declination, Real unixSeconds, Real latitude, Real longitude)
{
	const Real days = daysSince2000(unixSeconds), a = kDeg * rightAscension, d = kDeg * declination;
	return overHorizon(ofTheDay({std::cos(d) * std::cos(a), std::cos(d) * std::sin(a), std::sin(d)}, days), days, latitude, longitude);
}

Vec3 sunlight(Real height, Real up, Real haze)
{
	// Air, dust and ozone of Unreal's sky, so that the clouds get the same light as the ground under them.
	constexpr Real kGround = 6360.0e3, kTop = 6460.0e3;
	constexpr int kSteps = 40;
	const Real radius = kGround + height, inner = square(radius) * (up * up - 1.0);
	if (up < 0.0 && inner + kGround * kGround >= 0.0) return {}; // the Earth stands in the way
	const Real step = (-radius * up + std::sqrt(std::max(inner + kTop * kTop, 0.0))) / kSteps;
	Vec3 depth;
	for (int i = 0; i < kSteps; ++i)
	{
		const Real t = (i + 0.5) * step, above = std::max(std::sqrt(radius * radius + t * t + 2.0 * radius * up * t) - kGround, 0.0);
		const Real air = std::exp(-above / 8000.0), dust = 4.44e-6 * haze * std::exp(-above / 1200.0), ozone = std::max(0.0, 1.0 - std::abs(above - 25000.0) / 15000.0);
		depth += (Vec3{5.802e-6, 13.558e-6, 33.1e-6} * air + Vec3{0.650e-6, 1.881e-6, 0.085e-6} * ozone + Vec3{dust, dust, dust}) * step;
	}
	return {std::exp(-depth.x), std::exp(-depth.y), std::exp(-depth.z)};
}

Real moonshine(Real lit)
{
	// Allen's formula: magnitudes lost by the angle between sun and Earth seen from the moon.
	const Real angle = std::acos(clampReal(2.0 * lit - 1.0, -1.0, 1.0)) / kDeg;
	return std::pow(10.0, -0.4 * (0.026 * angle + 4.0e-9 * square(square(angle))));
}

Real skylight(Real sunElevation)
{
	static constexpr Table<9> kPowersOfTen{{-18.0, -3.0}, {-12.0, -2.1}, {-6.0, 0.5}, {-3.0, 1.6}, {0.0, 2.8}, {5.0, 3.6}, {15.0, 3.95}, {40.0, 4.12}, {90.0, 4.2}};
	return std::pow(10.0, kPowersOfTen.at(sunElevation / kDeg));
}

SkyState skyAt(Real unixSeconds, const WeatherState& weather)
{
	SkyState sky;
	sky.sun = sunAt(unixSeconds);
	sky.moon = moonAt(unixSeconds);
	sky.pole = starAt(0.0, 90.0, unixSeconds);
	sky.spring = starAt(0.0, 0.0, unixSeconds);
	// The axis of the moon stands on the plane of the Earth's way around the sun, to within a degree and a half.
	const Vec3 upright = starAt(270.0, 66.56, unixSeconds);
	sky.moonNorth = normalized(upright - sky.moon.direction * dot(upright, sky.moon.direction));
	lightUp(sky, weather);
	return sky;
}

void lightUp(SkyState& sky, const WeatherState& weather)
{
	constexpr Real kLowClouds = 2000.0, kIceClouds = 9000.0;
	sky.night = 1.0 - smoothStep(-0.10, 0.02, sky.sun.elevation);
	sky.haze = clampReal((weather.haze - 0.0136) / 0.00444, 1.0, 40.0); // what is lost at the sea beyond the air itself
	sky.sunHigh = kSunLux * sunlight(kIceClouds, sky.sun.direction.z, sky.haze);
	sky.sunLow = kSunLux * sunlight(kLowClouds, sky.sun.direction.z, sky.haze);
	const Real phase = std::acos(clampReal(2.0 * sky.moon.lit - 1.0, -1.0, 1.0));
	sky.moonLight = sky.sun.elevation < 0.0 ? kNightEye * kMoonLux * moonshine(sky.moon.lit) * sunlight(kLowClouds, sky.moon.direction.z, sky.haze).y : 0.0;
	sky.moonDisc = kMoonLux / 6.42e-5 * std::exp(-0.88 * phase); // the disc covers 6.42e-5 of the sky, and its dust sends light back the way it came

	const Real rain = saturate(weather.rain / 12.0), cloud = saturate(weather.cloud);
	// Measured on the shade that the shader throws: small clouds come out smaller than asked, and the last gaps close late.
	sky.cover = cloud + 0.08 * saturate(cloud / 0.05) * (1.0 - smoothStep(0.1, 0.5, cloud)) + 0.4 * std::pow(std::max(10.0 * cloud - 9.0, 0.0), 3.0);
	// Rising air gives its water back where it has cooled down to its dew point (Magnus): 125 m for each degree. In rain the clouds hang lower, but not on the road.
	const Real t = weather.airTemperature, wet = std::log(clampReal(weather.humidity, 0.05, 1.0)) + 17.62 * t / (243.12 + t), dew = 243.12 * wet / (17.62 - wet);
	sky.base = clampReal(125.0 * (t - dew), 700.0, 2200.0);
	sky.thick = mix(600.0, 1000.0, cloud) + 1600.0 * saturate(weather.rain / 8.0);
	sky.water = 0.045 + 0.035 * rain;
	sky.ice = (0.25 + 0.5 * cloud) * (1.0 - rain);
	sky.through = 1.0 / (1.0 + 0.11 * 0.8 * sky.water * sky.thick);
	sky.open = 1.0 - cloud * (1.0 - sky.through);
	sky.closed = smoothStep(0.75, 1.15, sky.cover);
	sky.strength = 1.0 - 0.98 * smoothStep(0.85, 1.25, sky.cover);
	sky.air = mix(sky.open, 0.02, sky.closed);
	sky.fog = weather.mist - weather.haze * (1.0 - sky.closed);
	const Vec3 above = sky.sunLow * std::max(sky.sun.direction.z, 0.0) + Vec3{0.80, 0.90, 1.05} * (sky.moonLight * std::max(sky.moon.direction.z, 0.0) + skylight(sky.sun.elevation));
	// Under a closed sky the horizon is not half as bright as the mean of the sky. By night the lamps of the towns are what lights rain and mist.
	sky.grey = above * (0.43 * sky.through / kPi) + Vec3{1.0, 0.79, 0.55} * (0.06 * sky.night);
}

void describe(const SkyState& sky, const WeatherState& weather, SkyVector (&out)[kSkyVectors])
{
	const auto put = [&out](int number, const char* name, const Vec3& way, Real last) { out[number] = {name, {way.x, -way.y, way.z, last}}; };
	const auto light = [&out](int number, const char* name, const Vec3& colour, Real last) { out[number] = {name, {colour.x, colour.y, colour.z, last}}; };
	put(0, "SunWay", sky.sun.direction, sky.strength);
	put(1, "MoonWay", sky.moon.direction, sky.moonDisc);
	put(2, "MoonUp", sky.moonNorth, sky.moonLight);
	put(3, "Pole", sky.pole, 0.0);
	put(4, "Spring", sky.spring, sky.haze);
	light(5, "SunHigh", sky.sunHigh, sky.ice);
	light(6, "SunLow", sky.sunLow, sky.open);
	out[7] = {"Drift", {weather.lowDrift.x, -weather.lowDrift.y, weather.highDrift.x, -weather.highDrift.y}};
	out[8] = {"Cover", {sky.cover, sky.water, sky.base, sky.thick}};
}
} // namespace corniche
