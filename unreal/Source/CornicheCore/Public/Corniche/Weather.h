// Rain, wind, clouds and water on the road. One state feeds the light, the materials, the sound and the grip of the tyres, so that a road that looks wet is wet.
#pragma once

#include "Corniche/Math.h"

namespace corniche
{
struct WeatherOrder
{
	Real rain = 0.0;                 // mm/h: 1 drizzle, 5 steady, 15 heavy, 50 storm
	Real cloud = 0.2;                // share of the sky that is covered
	Real wind = 2.0;                 // m/s
	Real windFrom = 1.2;             // rad, direction it comes from, from the east towards the north
	Real airTemperature = 22.0;      // degrees C
	Real humidity = 0.55;
};

/** An order with what goes with it: rain brings its own clouds and damp air. */
CORNICHECORE_API WeatherOrder usualWeather(Real rain, Real cloud, Real wind = 2.0, Real airTemperature = 22.0);

struct WeatherState
{
	Real rain = 0.0;                 // mm/h that fall now
	Real cloud = 0.0;
	Real film = 0.0;                 // mm of water on a road in good condition
	Real puddle = 0.0;               // mm in the hollows
	Real wetness = 0.0;              // 0 dry, 1 dark and shining
	Real humidity = 0.55;
	Real haze = 0.05;                // 1/km, extinction of the dry air
	Real mist = 0.05;                // 1/km, the same with the rain in it
	Real airTemperature = 22.0, roadTemperature = 30.0;
	Real airDensity = 1.2;           // kg/m³
	Vec3 wind{};                     // m/s, the way it blows
	Vec3 lowDrift{}, highDrift{};    // m, how far it has carried the clouds a kilometre up and those of ice
};

class CORNICHECORE_API WeatherModel
{
public:
	/** Puts the weather there at once, as if it had lasted. The clouds stay where the wind had carried them. */
	void settle(const WeatherOrder& order, Real sunElevation);
	/** Rain comes and goes in seconds, the road gets wet in a minute and takes much longer to dry. The result does not depend on the size of the steps. */
	void update(const WeatherOrder& order, Real sunElevation, Real dt);
	const WeatherState& state() const { return now; }

	/** Water that a slope lets stand under a steady rain, mm. */
	static Real steadyFilm(Real rain);

private:
	void derive(const WeatherOrder& order, Real sunElevation);
	WeatherState now;
};
} // namespace corniche
