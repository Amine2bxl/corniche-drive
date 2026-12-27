// What stands in the sky and how much light it gives: sun, moon and its phase, the axes of the stars, the clouds and what gets through them. These numbers feed the lights of the game
// and the material of its dome (Shaders/Sky.hlsl).
#pragma once

#include "Corniche/Weather.h"

namespace corniche
{
/** Monaco. World axes: x to the east, y to the north, z up. */
inline constexpr Real kLatitude = 43.74, kLongitude = 7.42;
/** Light of the sun on a surface facing it, before the air takes its share, lux. */
inline constexpr Real kSunLux = 128000.0;
/** Light of a full moon, lux. */
inline constexpr Real kMoonLux = 0.27;
/** An eye used to the dark sees by moonlight what a camera set for street lamps does not. Moonlight and stars are drawn this many times stronger than they are. */
inline constexpr Real kNightEye = 10.0;

struct SkyBody
{
	Vec3 direction{0.0, 0.0, 1.0};   // from the ground towards it
	Real elevation = 0.0;            // rad above the horizon, without refraction
	Real lit = 1.0;                  // share of the disc that is lit: the moon only
};
/** `unixSeconds`: seconds since 1 January 1970, UTC. The sun is right to 0.03 degree and the moon to half a degree between 1950 and 2050. */
CORNICHECORE_API SkyBody sunAt(Real unixSeconds, Real latitude = kLatitude, Real longitude = kLongitude);
CORNICHECORE_API SkyBody moonAt(Real unixSeconds, Real latitude = kLatitude, Real longitude = kLongitude);
/** Way to a star, given by its place in a catalogue of the year 2000, degrees. */
CORNICHECORE_API Vec3 starAt(Real rightAscension, Real declination, Real unixSeconds, Real latitude = kLatitude, Real longitude = kLongitude);
/** Seconds since 1970 of a local time in Monaco, summer time included. */
CORNICHECORE_API Real monacoTime(int year, int month, int day, Real hour);

/** Share of the light of the sun, red, green and blue, that gets down to a height above the sea; `up`: sine of its elevation. The air is that of the engine; `haze` multiplies its dust. */
CORNICHECORE_API Vec3 sunlight(Real height, Real up, Real haze);
/** Light of the moon by the share of its disc that is lit, 1 when full. A half moon gives eleven times less light than a full one. */
CORNICHECORE_API Real moonshine(Real lit);

struct SkyState
{
	SkyBody sun, moon;
	Real night = 0.0;                // 0 in full day, 1 when the lamps have to be on
	Vec3 moonNorth{0.0, 0.0, 1.0};   // towards the north of the moon, at right angles to the way to it
	Vec3 pole{}, spring{};           // axes of the stars of the year 2000: their pole, and the place of right ascension 0 on their equator
	Vec3 sunHigh{}, sunLow{};        // light of the sun on a surface facing it, where the clouds of ice are and where the low ones are, lux
	Real moonLight = 0.0;            // light of the moon on a surface facing it, lux, as the eye feels it
	Real moonDisc = 0.0;             // cd/m² of the lit part of its disc
	Real haze = 1.0;                 // dust and salt in the air, 1 in the purest
	Real cover = 0.0;                // what the shader takes for the share of the country under low clouds; above 1.2 not a gap is left
	Real base = 1200.0, thick = 800.0; // m: height of the low clouds above the sea, and how high they grow
	Real water = 0.05;               // 1/m, light lost in them
	Real ice = 0.0;                  // clouds of ice, 0 to 1
	Real through = 1.0;              // share of the light that comes out below the low clouds
	Real open = 1.0;                 // share of the light of the sun that reaches the ground, over the whole country
	Real closed = 0.0;               // 0 while the sun finds gaps, 1 when there are none
	Real strength = 1.0;             // share of the truth at which the lights of the sun and the moon are set. Under a closed sky they are nearly off: nothing of them may bounce off walls that they do not reach. The shaders divide by it what they take from the air
	Real air = 1.0;                  // share of the air between the eye and far hills that the sun shines on
	Real fog = 0.0;                  // what rain and mist take at the sea, 1/km; under a closed sky the haze too, since no sun shines on it any more
	Vec3 grey{};                     // light of the horizon under a closed sky, cd/m²: the colour of that fog
};
CORNICHECORE_API SkyState skyAt(Real unixSeconds, const WeatherState& weather);
/** Everything that follows from where the sun and the moon of `sky` stand. */
CORNICHECORE_API void lightUp(SkyState& sky, const WeatherState& weather);
/** Light of a clear sky without the sun on level ground, lux, from full day to a night without a moon. */
CORNICHECORE_API Real skylight(Real sunElevation);

/** Four numbers that Shaders/Sky.hlsl and Shaders/Shade.hlsl read under this name, in the axes of the engine: x to the east, y to the south, z up. */
struct SkyVector { const char* name = ""; Real value[4]{}; };
inline constexpr int kSkyVectors = 9;
CORNICHECORE_API void describe(const SkyState& sky, const WeatherState& weather, SkyVector (&out)[kSkyVectors]);
} // namespace corniche
