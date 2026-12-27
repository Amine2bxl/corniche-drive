#include "Check.h"
#include "Corniche/Weather.h"

using namespace corniche;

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
