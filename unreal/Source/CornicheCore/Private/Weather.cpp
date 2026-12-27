#include "Corniche/Weather.h"

namespace corniche
{
WeatherOrder usualWeather(Real rain, Real cloud, Real wind, Real airTemperature)
{
	WeatherOrder order;
	const Real wet = smoothStep(0.0, 1.0, rain); // a drizzle needs a covered sky already
	order.rain = std::max(rain, 0.0);
	order.cloud = std::max(saturate(cloud), wet);
	order.wind = wind;
	order.airTemperature = airTemperature;
	order.humidity = mix(0.55 + 0.10 * order.cloud, 0.92, wet);
	return order;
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
	now.airDensity = 101325.0 / (287.05 * (now.airTemperature + 273.15)) * (1.0 - 0.012 * now.humidity);
	// Clear air lets see 60 km, rain hides what is a few kilometres away.
	now.haze = 3.0 / 60.0 * (1.0 + 2.5 * std::pow(now.humidity, 6.0));
	now.mist = now.haze + 0.36 * std::pow(std::max(now.rain, 0.0), 0.63);
	now.wind = Vec3{-std::cos(order.windFrom), -std::sin(order.windFrom), 0.0} * order.wind;
}

void WeatherModel::settle(const WeatherOrder& order, Real sunElevation)
{
	now.rain = order.rain;
	now.cloud = order.cloud;
	now.humidity = order.humidity;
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
		now.humidity += (order.humidity - now.humidity) * lagFactor(h, 40.0);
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
	// The hills hold the wind back near the ground: a kilometre up it is stronger by half. Nine kilometres up it comes from the west all year round.
	const auto carry = [dt](Vec3& drift, const Vec3& speed) {
		drift += speed * dt;
		drift = {std::remainder(drift.x, 5.0e6), std::remainder(drift.y, 5.0e6), 0.0};
	};
	carry(now.lowDrift, 1.6 * now.wind);
	carry(now.highDrift, {21.0, -7.5, 0.0});
}
} // namespace corniche
