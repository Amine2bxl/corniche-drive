// The curtain in front of a world that gets ready, and the car that comes back to the road.
#include "Check.h"
#include "Corniche/CarSound.h"
#include "Corniche/Effects.h"
#include "Corniche/Session.h"
#include "TestHost.h"

#include <memory>
#include <vector>

using namespace corniche;

namespace
{
/** Seconds until it opens, for work that is left at each moment. */
template <typename Work>
Real opening(Curtain& curtain, Work work, Real picture = 1.0 / 60.0, Real ground = 0.0, Real most = 4000.0)
{
	for (Real time = 0.0; time < most; time += picture)
	{
		curtain.update(time >= ground, work(time), picture);
		if (curtain.isOpen()) return time;
	}
	return -1.0;
}
} // namespace

TEST("curtain: opens when the ground is there, nothing is left to do and the pictures come evenly")
{
	Curtain curtain;
	EXPECT(curtain.shade() == 1.0 && !curtain.isOpen());
	const Real quick = opening(curtain, [](Real) { return 0.0; });
	EXPECT(quick < 1.2 && !curtain.gaveUp());
	Real before = curtain.shade();
	for (int i = 0; i < 120; ++i) { curtain.update(true, 0.0, 1.0 / 60.0); EXPECT(curtain.shade() <= before && before - curtain.shade() < 0.02); before = curtain.shade(); }
	EXPECT(curtain.shade() == 0.0);

	curtain.close();
	EXPECT_NEAR(opening(curtain, [](Real) { return 0.0; }, 1.0 / 60.0, 7.0), 8.0, 0.1); // the ground comes last
	curtain.close();
	// Ten minutes of compiling in three waves, with nothing to do for a moment in between.
	const auto waves = [](Real t) { const Real part = std::fmod(t, 200.0); return t < 600.0 ? std::max(0.0, std::floor(3000.0 - 15.05 * part)) : 0.0; };
	const Real slow = opening(curtain, waves);
	SHOW("nothing to do: opens after %.1f s; ten minutes of work: after %.0f s", quick, slow);
	EXPECT(slow > 600.0 && slow < 603.0 && !curtain.gaveUp());
	curtain.close();
	EXPECT_NEAR(opening(curtain, [](Real) { return 0.0; }, 0.2), Curtain::kEnough, 0.5); // five pictures per second, for ever
	EXPECT(!curtain.gaveUp());
}

TEST("curtain: never waits for ever")
{
	Curtain curtain;
	EXPECT_NEAR(opening(curtain, [](Real) { return 40.0; }), Curtain::kStuck, 1.0);
	EXPECT(curtain.gaveUp());
	curtain.close();
	EXPECT_NEAR(opening(curtain, [](Real t) { return 3.0 + std::fmod(std::floor(t * 4.0), 2.0); }), Curtain::kStuck, 1.0); // up and down on the spot is no progress
	curtain.close();
	EXPECT_NEAR(opening(curtain, [](Real) { return 0.0; }, 1.0 / 60.0, 1.0e9), Curtain::kStuck, 1.0); // a world without ground
	curtain.close();
	EXPECT_NEAR(opening(curtain, [](Real t) { return std::fmod(t, 10.0) < 5.0 ? 1000.0 : 0.5; }), Curtain::kLongest, 1.0); // new work all the time
	EXPECT(curtain.gaveUp());
}

TEST("rescue: a car in the sea comes back to the last good place of the road, behind a black picture")
{
	Rescue rescue;
	rescue.setDistance(100.0);
	const Real dt = 1.0 / 60.0;
	Rescue::Where where;
	const auto drive = [&](Real seconds, Real& asked) {
		asked = -1.0;
		Real before = rescue.shade();
		for (Real time = 0.0; time < seconds; time += dt)
		{
			if (rescue.update(where, dt) && asked < 0.0) { asked = time; EXPECT(rescue.shade() == 1.0); rescue.placed(); where = {true, rescue.distance(), false, false}; }
			EXPECT(std::abs(rescue.shade() - before) < 0.05); // no jump to black
			before = rescue.shade();
		}
	};
	Real asked = 0.0;
	where = {true, 480.0, false, false};
	drive(2.0, asked);
	where = {false, 0.0, false, false}; // over the rail
	drive(1.5, asked);
	EXPECT(asked < 0.0 && rescue.shade() == 0.0);
	where = {false, 512.0, true, false};
	drive(1.0, asked);
	EXPECT(asked < 0.0);
	where = {false, 0.0, false, false}; // the first plunge does not count, it comes up again
	drive(0.5, asked);
	where = {false, 0.0, true, false};
	drive(8.0, asked);
	SHOW("brought back %.1f s after it stays in the water, at %.0f m", asked, rescue.distance());
	EXPECT(asked > 2.0 && asked < 5.0);
	EXPECT(rescue.distance() == 480.0 && rescue.shade() == 0.0);

	// Swallowed at once by the same hole: further back each time, never before the start.
	where = {false, 0.0, false, true};
	drive(3.0, asked);
	EXPECT(asked < 0.6 && rescue.distance() == 420.0);
	for (int i = 0; i < 9; ++i) { where = {false, 0.0, false, true}; drive(3.0, asked); }
	EXPECT(rescue.distance() == 0.0);

	// The player takes the car back to the road before that: nothing happens later.
	where = {false, 0.0, true, false};
	drive(2.0, asked);
	rescue.placed();
	where = {true, 30.0, false, false};
	drive(6.0, asked);
	EXPECT(asked < 0.0 && rescue.shade() == 0.0);
}

TEST("rescue: when there is no ground yet it stays black and looks further back")
{
	Rescue rescue;
	rescue.setDistance(500.0);
	int asks = 0;
	for (int i = 0; i < 60 * 4; ++i) asks += rescue.update({false, 0.0, false, true}, 1.0 / 60.0) ? 1 : 0;
	EXPECT(asks > 180 && rescue.shade() == 1.0);
	EXPECT(rescue.distance() <= 380.0 && rescue.distance() >= 260.0);
	rescue.placed();
	for (int i = 0; i < 120; ++i) EXPECT(!rescue.update({true, rescue.distance(), false, false}, 1.0 / 60.0));
	EXPECT(rescue.shade() == 0.0);
}

TEST("splash: a car that falls into the sea throws it up, and the water falls back")
{
	for (const Real rate : {30.0, 144.0})
	{
		auto host = std::make_unique<TestHost>(makeRS6());
		auto effects = std::make_unique<RoadEffects>();
		effects->clear();
		host->environment.seaLevel = 0.0;
		host->ground = [](const Vec3&) { return GroundSample(); };
		host->body.position = {0.0, 0.0, 6.0};
		host->body.velocity = {14.0, 0.0, 0.0};
		PoseHistory poses;
		Real highest = 0.0, most = 0.0, early = 0.0, left = 0.0;
		std::size_t puffs = 0;
		for (Real time = 0.0; time < 7.0; time += 1.0 / rate)
		{
			while (host->time < time + host->tick) { poses.push(PoseHistory::capture(host->time, host->body, host->tele(), host->car.specification())); host->step(); }
			VisualState shown;
			if (!poses.sample(time, shown)) continue;
			effects->update(host->car.specification(), shown, {}, 1.0 / rate);
			effects->splash(host->car.specification(), shown, 0.0, {}, 1.0 / rate);
			Real matter = 0.0;
			for (std::size_t i = 0; i < effects->air().size(); ++i)
			{
				const Puffs::Puff& puff = effects->air().puff(i);
				if (puff.kind != PuffKind::Water) continue;
				highest = std::max(highest, puff.position.z);
				matter += puff.matter * puff.presence();
				EXPECT(puff.position.z > 0.0);
			}
			if (time < 0.7) early = std::max(early, matter);
			most = std::max(most, matter);
			puffs = std::max(puffs, effects->air().size());
			left = matter;
		}
		SHOW("%3.0f pictures/s: up to %.0f m2 of water in %zu puffs, %.1f m high, %.1f m2 left after seven seconds", rate, most, puffs, highest, left);
		EXPECT(early == 0.0); // it is still in the air
		EXPECT(most > 12.0 && most < 120.0 && puffs < 300);
		EXPECT(highest > 2.5 && highest < 9.0);
		EXPECT(left < 0.15 * most);
	}
}

TEST("splash: heard outside and inside, then it dies away")
{
	for (const VoicePlace place : {VoicePlace::FrontAxle, VoicePlace::Cabin})
	{
		auto voice = std::make_unique<CarVoice>();
		voice->setup(place, makeRS6Engine(), makeRS6Cabin(), 48000.0f);
		voice->setListener(6.0f, 0.0f);
		SoundInput input;
		Real time = 0.0;
		std::vector<float> out(static_cast<std::size_t>(400 * voice->channels()));
		const auto loud = [&](Real seconds, float splash) {
			Real most = 0.0;
			for (const Real end = time + seconds; time < end;)
			{
				time += 1.0 / 120.0;
				input.time = time;
				input.splash = splash;
				voice->push(input);
				voice->render(out.data(), 400);
				for (float x : out) { EXPECT(std::abs(x) <= 1.0f); most = std::max(most, static_cast<Real>(std::abs(x))); }
			}
			return most;
		};
		const Real calm = loud(1.0, 0.0f), blow = loud(0.4, 0.9f);
		loud(6.0, 0.0f);
		const Real after = loud(1.0, 0.0f);
		SHOW("%s: calm %.4f, splash %.2f, later %.4f of full scale", place == VoicePlace::Cabin ? "cabin" : "outside", calm, blow, after);
		EXPECT(calm < 0.02 && blow > 0.08 && after < 0.02);
	}
}
