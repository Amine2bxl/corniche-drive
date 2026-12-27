#include "Check.h"
#include "Corniche/Effects.h"
#include "TestHost.h"

#include <memory>
#include <vector>

using namespace corniche;

namespace
{
/** A car driven at 120 Hz and looked at as many times per second as one wants, as in the game. */
struct Watched
{
	TestHost host;
	PoseHistory poses;
	std::unique_ptr<RoadEffects> effects = std::make_unique<RoadEffects>();
	Vec3 wind{};
	Real picture, shownTime = 0.0;
	Real most = 0.0;                 // puffs seen at once

	Watched(const VehicleSpec& spec, Real picturesPerSecond) : host(spec), picture(1.0 / picturesPerSecond) { effects->clear(); }

	template <typename Each>
	void run(Real seconds, Each each)
	{
		for (const Real end = shownTime + seconds - 1e-9; shownTime < end;)
		{
			shownTime += picture;
			while (host.time < shownTime + host.tick)
			{
				poses.push(PoseHistory::capture(host.time, host.body, host.tele(), host.car.specification()));
				host.step();
			}
			VisualState shown;
			if (!poses.sample(shownTime, shown)) continue;
			effects->update(host.car.specification(), shown, wind, picture);
			most = std::max(most, static_cast<Real>(effects->air().size()));
			each(shown);
		}
	}
	void run(Real seconds) { run(seconds, [](const VisualState&) {}); }

	Real matter(PuffKind kind) const
	{
		Real sum = 0.0;
		for (std::size_t i = 0; i < effects->air().size(); ++i)
			if (effects->air().puff(i).kind == kind) sum += effects->air().puff(i).matter;
		return sum;
	}
	/** Metres of rubber darker than a share, behind some wheels. */
	Real blackened(Real share, int firstWheel, int lastWheel) const
	{
		Real sum = 0.0;
		for (std::size_t i = 0; i < effects->road().size(); ++i)
		{
			const Sprite& piece = effects->road().piece(i);
			const int wheel = static_cast<int>(std::lround(piece.more[0] * 4.0f));
			if (wheel >= firstWheel && wheel <= lastWheel && 0.5f * (piece.colour[0] + piece.colour[1]) > static_cast<float>(share)) sum += 2.0 * length(piece.along);
		}
		return sum;
	}
};

/** Rolling at a speed, all assists off. */
void roll(Watched& car, Real speed)
{
	car.host.body = car.host.car.place({0, 0, 0}, {0, 0, 1}, 0.0, speed);
	car.host.car.setTyreTemperature(70.0);
	car.host.controls.stability = StabilityMode::Off;
}

std::function<GroundSample(const Vec3&)> surface(SurfaceKind kind, Real water)
{
	return [=](const Vec3& p) {
		GroundSample g;
		g.hit = true;
		g.point = {p.x, p.y, 0.0};
		g.surface = kind;
		g.waterMm = water;
		return g;
	};
}
} // namespace

TEST("effects: a car that rolls on a dry road leaves nothing behind")
{
	Watched car(makeRS6(), 60.0);
	roll(car, 30.0);
	car.host.controls.throttle = 0.2;
	car.run(3.0);
	EXPECT(car.effects->air().size() == 0 && car.effects->fire().size() == 0);
	EXPECT(car.blackened(0.02, 0, 3) == 0.0);
}

TEST("effects: locked wheels draw two black lines as long as the slide, at any frame rate")
{
	Real first = 0.0;
	for (const Real rate : {30.0, 60.0, 144.0})
	{
		Watched car(makeSVJ(), rate);
		roll(car, 22.0);
		car.run(0.3);
		Real from = -1.0, to = 0.0;
		car.host.controls.handbrake = 1.0;
		car.run(1.2, [&](const VisualState& shown) {
			if (std::abs(shown.wheels[2].spinSpeed) > 3.0) return;
			if (from < 0.0) from = shown.wheels[2].contact.x;
			to = shown.wheels[2].contact.x;
		});
		const Real black = car.blackened(0.35, 2, 2);
		std::printf("    %3.0f pictures/s: %.2f m locked, %.2f m of rubber, %zu pieces, smoke %.2f m2\n", rate, to - from, black, car.effects->road().size(), car.matter(PuffKind::Smoke));
		EXPECT(to - from > 8.0);
		EXPECT_NEAR(black, to - from, 2.2);
		EXPECT(car.blackened(0.35, 0, 1) == 0.0);
		EXPECT(car.matter(PuffKind::Smoke) > 0.5);
		// No hole and no overlap between two pieces of the same line, and all of them look up.
		const TyreMarks& marks = car.effects->road();
		for (std::size_t i = 0; i < marks.size(); ++i) EXPECT(cross(marks.piece(i).along, marks.piece(i).across).z <= 0.0);
		for (std::size_t i = 0; i + 1 < marks.size(); ++i)
		{
			const Sprite& a = marks.piece(i);
			for (std::size_t j = i + 1; j < std::min(marks.size(), i + 5); ++j)
			{
				const Sprite& b = marks.piece(j);
				if (a.more[0] != b.more[0] || length(b.along) == 0.0) continue;
				EXPECT(length(a.centre + a.along - (b.centre - b.along)) < 0.03);
				break;
			}
		}
		if (first == 0.0) first = black;
		EXPECT_NEAR(black, first, 1.2);
	}
}

TEST("effects: a burnout smokes more and more, and as much at 30 as at 144 pictures per second")
{
	Real first = 0.0;
	for (const Real rate : {30.0, 60.0, 144.0})
	{
		Watched car(makeSVJ(), rate);
		car.host.controls.stability = StabilityMode::Off;
		car.host.car.setTyreTemperature(25.0);
		// Against a wall, so that the wheels go on spinning.
		Real early = 0.0, sum = 0.0;
		car.run(4.0, [&](const VisualState&) {
			car.host.body.velocity = {};
			car.host.body.position.x = 0.0;
			car.host.controls.throttle = 1.0;
			if (car.shownTime < 0.8) early = std::max(early, car.matter(PuffKind::Smoke));
			sum += car.matter(PuffKind::Smoke) * car.picture;
		});
		const VisualWheel& rear = PoseHistory::capture(0.0, car.host.body, car.host.tele(), car.host.car.specification()).wheels[2];
		std::printf("    %3.0f pictures/s: tread at %.0f C, %.0f kW of slide, %.1f m2 of smoke at first, %.1f in the end, at most %.0f puffs\n", rate, rear.treadTemperature, 1e-3 * rear.slidePower, early, car.matter(PuffKind::Smoke), car.most);
		EXPECT(early < 1.0 && car.matter(PuffKind::Smoke) > 10.0 && car.most < 0.8 * Puffs::kCapacity);
		if (first == 0.0) first = sum;
		EXPECT_NEAR(sum / first, 1.0, 0.15);
	}
}

TEST("effects: spray grows with speed and water, dust only rises beside the road")
{
	const TyreSpec tyre = makeSVJ().axles[1].tyre;
	VisualWheel wheel;
	wheel.grounded = true;
	wheel.load = 4500.0;
	const auto spray = [&](Real speed, Real water) { wheel.waterMm = water; wheel.spinSpeed = speed / tyre.radius; return RoadEffects::outputOf(tyre, wheel, speed).spray; };
	EXPECT(spray(30.0, 0.0) == 0.0 && spray(3.0, 2.0) == 0.0);
	EXPECT(spray(40.0, 1.0) > 1.4 * spray(30.0, 1.0) && spray(30.0, 2.0) > 1.4 * spray(30.0, 1.0));

	Watched wet(makeSVJ(), 60.0);
	wet.host.ground = surface(SurfaceKind::Asphalt, 1.0);
	roll(wet, 33.0);
	wet.host.controls.throttle = 0.3;
	wet.run(3.0);
	Real highest = 0.0, farthest = 0.0;
	for (std::size_t i = 0; i < wet.effects->air().size(); ++i)
	{
		const Puffs::Puff& puff = wet.effects->air().puff(i);
		EXPECT(puff.kind == PuffKind::Spray);
		EXPECT(puff.position.z > 0.2 * puff.size());
		highest = std::max(highest, puff.position.z + 0.5 * puff.size());
		farthest = std::max(farthest, wet.host.body.position.x - puff.position.x);
	}
	std::printf("    33 m/s on 1 mm of water: %.1f m2 in %zu puffs, up to %.1f m high, %.0f m long\n", wet.matter(PuffKind::Spray), wet.effects->air().size(), highest, farthest);
	EXPECT(highest > 1.2 && highest < 4.5 && farthest > 15.0 && farthest < 70.0);

	Watched beside(makeRS6(), 60.0);
	beside.host.ground = surface(SurfaceKind::Gravel, 0.0);
	roll(beside, 15.0);
	beside.run(1.5);
	EXPECT(beside.matter(PuffKind::Dust) > 1.0 && beside.matter(PuffKind::Smoke) == 0.0);
	EXPECT(beside.effects->road().size() > 20);
}

TEST("effects: a puff thins out as it spreads, and goes with the wind")
{
	const auto one = [](Real step) {
		auto air = std::make_unique<Puffs>();
		Puffs::Puff puff;
		puff.position = {0, 0, 1};
		puff.velocity = {10, 0, 2};
		puff.life = 4.0;
		puff.matter = 0.5;
		air->add(puff, {}, 0.0);
		for (Real t = 0.0; t < 2.0 - 1e-9; t += step) air->update({4, 0, 0}, step);
		return air->puff(0);
	};
	const Puffs::Puff coarse = one(0.1), fine = one(0.005);
	EXPECT(length(coarse.position - fine.position) < 1e-6);              // the way does not depend on the frame rate
	EXPECT_NEAR(coarse.velocity.x, 0.65 * 4.0, 0.15);
	EXPECT(coarse.size() > 3.0 * coarse.born);

	auto air = std::make_unique<Puffs>();
	Puffs::Puff puff;
	puff.position = {5, 0, 1};
	puff.life = 100.0;
	puff.matter = 0.5;
	puff.growth = 1.0;
	air->add(puff, {}, 0.2);
	std::vector<Sprite> sprites(Puffs::kCapacity);
	EXPECT(air->draw({0, 0, 1}, sprites.data(), sprites.size()) == 1);
	const float young = sprites[0].colour[3];
	const Real small = air->puff(0).size();
	air->update({}, 3.0);
	EXPECT(air->draw({0, 0, 1}, sprites.data(), sprites.size()) == 1);
	EXPECT_NEAR(young / sprites[0].colour[3], square(air->puff(0).size() / small), 0.05);
}

TEST("effects: rectangles face the eye, the farthest come first, a full sky makes room for new ones")
{
	Watched car(makeSVJ(), 60.0);
	car.host.ground = surface(SurfaceKind::Asphalt, 2.0);
	roll(car, 40.0);
	std::vector<Sprite> sprites(Puffs::kCapacity);
	const Vec3 eye{-6.0, 2.0, 1.8};
	int shuffled = 0, slanted = 0;
	std::size_t seen = 0;
	car.run(2.5, [&](const VisualState& shown) {
		const Vec3 from = shown.position + eye;
		seen = car.effects->air().draw(from, sprites.data(), sprites.size());
		for (std::size_t i = 0; i < seen; ++i)
		{
			const Vec3 sight = normalized(sprites[i].centre - from);
			if (i > 0 && length(sprites[i].centre - from) > length(sprites[i - 1].centre - from) + 1e-9) ++shuffled;
			if (dot(sight, cross(sprites[i].along, sprites[i].across)) <= 0.0 || std::abs(dot(sight, sprites[i].along)) > 1e-6 || std::abs(dot(sight, sprites[i].across)) > 1e-6 || std::abs(dot(sprites[i].along, sprites[i].across)) > 1e-6) ++slanted;
		}
	});
	EXPECT(seen > 50 && shuffled == 0 && slanted == 0);

	auto air = std::make_unique<Puffs>();
	for (int i = 0; i < 2000; ++i)
	{
		Puffs::Puff puff;
		puff.position = {static_cast<Real>(i % 37), 0, 1};
		puff.life = 5.0;
		puff.matter = 1.0;
		air->add(puff, {}, 0.1);
		if (i % 50 == 0) air->update({}, 0.4);
	}
	EXPECT(air->size() <= Puffs::kCapacity);
	const std::size_t drawn = air->draw({-10, 0, 1}, sprites.data(), sprites.size());
	EXPECT(drawn > 0 && drawn <= air->size());
}

TEST("effects: sparks fly along the wall, bounce, never fall through the road and go out")
{
	auto effects = std::make_unique<RoadEffects>();
	effects->clear();
	effects->scrape({0, 0, 0.5}, {0, 1, 0}, {25, 0, 0}, 900.0);
	const std::size_t many = effects->fire().size();
	EXPECT(many > 8 && many <= 26);
	effects->scrape({0, 0, 0.5}, {0, 1, 0}, {1, 0, 0}, 900.0);           // too slow to glow
	EXPECT(effects->fire().size() == many);
	Real lowest = 1e9, forward = 0.0;
	VisualState still;
	for (int i = 0; i < 120; ++i)
	{
		effects->update(makeSVJ(), still, {}, 1.0 / 60.0);
		for (std::size_t k = 0; k < effects->fire().size(); ++k)
		{
			lowest = std::min(lowest, effects->fire().spark(k).position.z);
			forward = std::max(forward, effects->fire().spark(k).position.x);
		}
	}
	EXPECT(effects->fire().size() == 0);
	EXPECT(lowest > -0.45 && forward > 4.0);

	effects->flash({-2.4, 0, 0.7}, {-1, 0, 0}, {40, 0, 0}, 1.0);
	EXPECT(effects->fire().size() >= 4);
	std::vector<Sprite> sprites(Glow::kCapacity);
	const std::size_t drawn = effects->fire().draw({-9, 1, 1.5}, {40, 0, 0}, 1.0 / 60.0, sprites.data(), sprites.size());
	EXPECT(drawn == effects->fire().size() && sprites[0].more[2] == 1.0f && sprites[0].colour[0] > 1.0f);
	// The road behind the car is lit for a moment.
	Vec3 place{};
	EXPECT(effects->fire().lamp(place) > 50.0 && place.x < -2.3 && place.x > -2.9);
	effects->update(makeSVJ(), still, {}, 0.12);
	EXPECT(effects->fire().size() == 0 && effects->fire().lamp(place) == 0.0);
}

TEST("effects: half the puffs make the same cloud")
{
	Real matter[2] = {}, puffs[2] = {};
	for (int i = 0; i < 2; ++i)
	{
		Watched car(makeSVJ(), 60.0);
		car.effects->setDetail(i == 0 ? 1.0 : 0.5);
		car.host.ground = surface(SurfaceKind::Asphalt, 1.0);
		roll(car, 33.0);
		car.host.controls.throttle = 0.3;
		car.run(2.0, [&](const VisualState&) { matter[i] += car.matter(PuffKind::Spray) * car.picture; });
		puffs[i] = static_cast<Real>(car.effects->air().size());
	}
	EXPECT_NEAR(puffs[1] / puffs[0], 0.5, 0.08);
	EXPECT_NEAR(matter[1] / matter[0], 1.0, 0.12);
}

TEST("effects: a car put elsewhere draws no line between the two places")
{
	Watched car(makeSVJ(), 60.0);
	roll(car, 20.0);
	car.host.controls.handbrake = 1.0;
	car.run(0.6);
	car.host.body.position += Vec3{500.0, 40.0, 0.0};
	car.effects->jump();
	car.poses.clear();
	car.run(0.5);
	Real longest = 0.0;
	for (std::size_t i = 0; i < car.effects->road().size(); ++i) longest = std::max(longest, 2.0 * length(car.effects->road().piece(i).along));
	EXPECT(longest > 0.1 && longest < 1.5);
	std::size_t first = 0, number = 0;
	EXPECT(car.effects->road().changed(first, number) && number <= car.effects->road().size());
	EXPECT(!car.effects->road().changed(first, number));
}
