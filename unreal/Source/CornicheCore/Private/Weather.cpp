#include "Corniche/Weather.h"

namespace corniche
{
namespace
{
Real turns(Real degrees) { return kDeg * std::fmod(degrees, 360.0); }

/** From a direction among the stars to a direction over the horizon. `days` since noon UTC of 1 January 2000. */
SkyBody overHorizon(Real rightAscension, Real declination, Real days, Real latitude, Real longitude)
{
	const Real sidereal = turns(280.46061837 + 360.98564736629 * days + longitude), hour = sidereal - rightAscension, lat = kDeg * latitude;
	SkyBody body;
	body.direction = {-std::cos(declination) * std::sin(hour), std::cos(lat) * std::sin(declination) - std::sin(lat) * std::cos(declination) * std::cos(hour),
		std::sin(lat) * std::sin(declination) + std::cos(lat) * std::cos(declination) * std::cos(hour)};
	body.elevation = std::asin(clampReal(body.direction.z, -1.0, 1.0));
	return body;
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
	const Real north = z * std::cos(tilt) + y * std::sin(tilt), across = y * std::cos(tilt) - z * std::sin(tilt);
	return overHorizon(std::atan2(across, x), std::asin(clampReal(north, -1.0, 1.0)), days, latitude, longitude);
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

Real WeatherModel::steadyFilm(Real rain)
{
	if (rain <= 0.0) return 0.0;
	// Gallaway's measurements: water above the stones of a road 5 m wide on each side of its crown, sloping by 2.5 %, with 0.6 mm between the stones. Below that the stones are only wet.
	const Real texture = 0.6, above = 0.103 * std::pow(texture, 0.11) * std::pow(5.0, 0.43) * std::pow(rain, 0.59) / std::pow(2.5, 0.42) - texture;
	return std::max(above, 0.0) + texture * (1.0 - std::exp(-rain / 2.5));
}

void WeatherModel::derive(const WeatherOrder& order, Real sunElevation)
{
	const Real sun = std::max(std::sin(sunElevation), 0.0) * (1.0 - 0.85 * now.cloud);
	now.airTemperature = order.airTemperature - 2.0 * saturate(now.rain / 8.0);
	const Real dry = now.airTemperature + 27.0 * sun;                                     // a black road in full sun is far warmer than the air
	now.roadTemperature = mix(dry, now.airTemperature + 1.0, saturate(now.film / 0.15));
	now.wetness = saturate(now.film / 0.12);
	now.airDensity = 101325.0 / (287.05 * (now.airTemperature + 273.15)) * (1.0 - 0.012 * order.humidity);
	// Clear air lets see 60 km, rain hides what is a few kilometres away.
	now.mist = 3.0 / 60.0 * (1.0 + 2.5 * std::pow(order.humidity, 6.0)) + 0.36 * std::pow(std::max(now.rain, 0.0), 0.63);
	now.wind = Vec3{-std::cos(order.windFrom), -std::sin(order.windFrom), 0.0} * order.wind;
}

void WeatherModel::settle(const WeatherOrder& order, Real sunElevation)
{
	now.rain = order.rain;
	now.cloud = order.cloud;
	now.film = steadyFilm(order.rain);
	now.puddle = 9.0 * saturate(order.rain / 6.0);
	derive(order, sunElevation);
}

void WeatherModel::update(const WeatherOrder& order, Real sunElevation, Real dt)
{
	if (dt <= 0.0) return;
	// Steps of a tenth of a second at most, always the same size, so that a slow picture gives the same road as four quick ones.
	const int steps = static_cast<int>(clampReal(std::ceil(dt / 0.1), 1.0, 600.0));
	const Real h = dt / steps;
	for (int i = 0; i < steps; ++i)
	{
		now.rain += (order.rain - now.rain) * lagFactor(h, 6.0);
		now.cloud += (order.cloud - now.cloud) * lagFactor(h, 20.0);
		if (now.rain < 0.02 && order.rain <= 0.0) now.rain = 0.0;
		const Real warm = std::max(std::sin(sunElevation), 0.0) * (1.0 - 0.85 * now.cloud);
		const Real target = steadyFilm(now.rain);
		// The road fills no faster than the rain falls, and runs off within half a minute; the last tenth of a millimetre has to evaporate.
		if (target >= now.film) now.film += std::min((target - now.film) * lagFactor(h, 40.0), h * now.rain / 3600.0);
		else
		{
			now.film += (std::max(target, 0.12) - now.film) * (now.film > 0.12 ? lagFactor(h, 35.0) : 0.0);
			if (now.film <= 0.1201) now.film = std::max(target, now.film - h * (0.12 / 540.0) * (0.35 + 1.6 * warm + 0.05 * order.wind));
		}
		const Real hollow = 9.0 * saturate(now.rain / 6.0);
		if (hollow >= now.puddle) now.puddle += std::min((hollow - now.puddle) * lagFactor(h, 150.0), 8.0 * h * now.rain / 3600.0); // fed by the road around it
		else now.puddle = std::max(hollow, now.puddle - h * (9.0 / 1500.0) * (0.35 + 1.6 * warm + 0.05 * order.wind));
	}
	derive(order, sunElevation);
}
} // namespace corniche
