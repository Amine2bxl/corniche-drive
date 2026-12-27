// Sun, moon, rain and water on the road. One state feeds the light, the materials, the sound and the grip of the tyres, so that a road that looks wet is wet.
#pragma once

#include "Corniche/Math.h"

namespace corniche
{
/** Monaco. World axes: x to the east, y to the north, z up. */
inline constexpr Real kLatitude = 43.74, kLongitude = 7.42;

struct SkyBody
{
	Vec3 direction{0.0, 0.0, 1.0};   // from the ground towards it
	Real elevation = 0.0;            // rad above the horizon, without refraction
	Real lit = 1.0;                  // share of the disc that is lit: the moon only
};
/** `unixSeconds`: seconds since 1 January 1970, UTC. The sun is right to 0.03 degree and the moon to half a degree between 1950 and 2050. */
CORNICHECORE_API SkyBody sunAt(Real unixSeconds, Real latitude = kLatitude, Real longitude = kLongitude);
CORNICHECORE_API SkyBody moonAt(Real unixSeconds, Real latitude = kLatitude, Real longitude = kLongitude);
/** Seconds since 1970 of a local time in Monaco, summer time included. */
CORNICHECORE_API Real monacoTime(int year, int month, int day, Real hour);

struct WeatherOrder
{
	Real rain = 0.0;                 // mm/h: 1 drizzle, 5 steady, 15 heavy, 50 storm
	Real cloud = 0.2;                // share of the sky that is covered
	Real wind = 2.0;                 // m/s
	Real windFrom = 1.2;             // rad, direction it comes from, from the east towards the north
	Real airTemperature = 22.0;      // degrees C
	Real humidity = 0.55;
};

struct WeatherState
{
	Real rain = 0.0;                 // mm/h that fall now
	Real cloud = 0.0;
	Real film = 0.0;                 // mm of water on a road in good condition
	Real puddle = 0.0;               // mm in the hollows
	Real wetness = 0.0;              // 0 dry, 1 dark and shining
	Real mist = 0.0;                 // 1/km, extinction of the air
	Real airTemperature = 22.0, roadTemperature = 30.0;
	Real airDensity = 1.2;           // kg/m³
	Vec3 wind{};                     // m/s, the way it blows
};

class CORNICHECORE_API WeatherModel
{
public:
	/** Puts the weather there at once, as if it had lasted. */
	void settle(const WeatherOrder& order, Real sunElevation);
	/** Rain comes and goes in seconds, the road gets wet in a minute and takes much longer to dry. The result does not depend on the size of the steps. */
	void update(const WeatherOrder& order, Real sunElevation, Real dt);
	const WeatherState& state() const { return now; }

	/** Water that a slope lets stand under a steady rain, mm. */
	static Real steadyFilm(Real rain);
	/** Light of the sun on a surface facing it, before the air takes its share, lux. */
	static constexpr Real kSunLux = 128000.0;
	/** Light of a full moon, lux. */
	static constexpr Real kMoonLux = 0.27;

private:
	void derive(const WeatherOrder& order, Real sunElevation);
	WeatherState now;
};
} // namespace corniche
