#include "Check.h"
#include "Corniche/Frames.h"

using namespace corniche;

namespace
{
Vec3 sample(int i) { return {std::sin(i * 1.7) * 3.0, std::cos(i * 2.3) * 2.0, std::sin(i * 0.9 + 1.0) * 4.0}; }
Quat sampleRotation(int i) { return Quat::fromYawPitchRoll(i * 0.61, std::sin(i * 1.0) * 1.2, std::cos(i * 0.7) * 2.0); }

/** Rotation of a vector as Unreal does it: same formula, left-handed axes. FQuat::RotateVector uses exactly this expression. */
Vec3 unrealRotate(const Quat& q, const Vec3& v) { return q.rotate(v); }
} // namespace

TEST("math: quaternions turn vectors the right way")
{
	const Vec3 left = Quat::fromAxisAngle({0, 0, 1}, kPi / 2).rotate({1, 0, 0});
	EXPECT_NEAR(left.y, 1.0, 1e-12);
	// Positive pitch lowers the nose.
	EXPECT(Quat::fromYawPitchRoll(0, 0.1, 0).rotate({1, 0, 0}).z < 0.0);
	for (int i = 0; i < 50; ++i)
	{
		const Quat q = sampleRotation(i);
		const Vec3 v = sample(i), back = q.unrotate(q.rotate(v));
		EXPECT_NEAR(length(back - v), 0.0, 1e-12);
		EXPECT_NEAR(length(q.rotate(v)), length(v), 1e-12);
		const Quat again = Quat::fromYawPitchRoll(q.yaw(), q.pitch(), q.roll());
		EXPECT_NEAR(length(again.rotate(v) - q.rotate(v)), 0.0, 1e-9);
	}
}

TEST("frames: converting to Unreal commutes with every operation the glue uses")
{
	for (int i = 0; i < 60; ++i)
	{
		const Quat q = sampleRotation(i);
		const Vec3 v = sample(i), w = sample(i + 100);
		// Rotate then convert = convert then rotate.
		const Vec3 a = frames::toUnrealPoint(q.rotate(v));
		const Vec3 b = unrealRotate(frames::mirrorRotation(q), frames::toUnrealPoint(v));
		EXPECT_NEAR(length(a - b), 0.0, 1e-9);
		// Speed of a point of a turning body: v = w x r in both worlds.
		const Vec3 c = frames::toUnrealPoint(cross(w, v));
		const Vec3 d = cross(frames::mirrorAngular(w), frames::toUnrealPoint(v));
		EXPECT_NEAR(length(c - d), 0.0, 1e-9);
		// Torque = r x F: the torque scale is the product of the force and length scales.
		const Vec3 e = frames::toUnrealTorque(cross(v, w));
		const Vec3 f = cross(frames::toUnrealPoint(v), frames::toUnrealForce(w));
		EXPECT_NEAR(length(e - f), 0.0, 1e-6);
		EXPECT_NEAR(length(frames::fromUnrealPoint(frames::toUnrealPoint(v)) - v), 0.0, 1e-12);
		// Composition of rotations survives the mirror.
		const Quat p = sampleRotation(i + 31);
		const Quat m = frames::mirrorRotation(q * p), n = frames::mirrorRotation(q) * frames::mirrorRotation(p);
		EXPECT_NEAR(std::abs(m.w * n.w + m.x * n.x + m.y * n.y + m.z * n.z), 1.0, 1e-12);
	}
}

TEST("math: a lag gives the same result in one step or in many")
{
	Real once = 0.0, many = 0.0;
	once += (1.0 - once) * lagFactor(0.5, 0.3);
	for (int i = 0; i < 1000; ++i) many += (1.0 - many) * lagFactor(0.0005, 0.3);
	EXPECT_NEAR(once, many, 1e-12);
}

TEST("math: tables interpolate and hold their ends")
{
	const Table<4> t{{0, 1}, {10, 3}, {20, 3}, {30, 0}};
	EXPECT_NEAR(t.at(-5), 1.0, 0.0);
	EXPECT_NEAR(t.at(5), 2.0, 1e-12);
	EXPECT_NEAR(t.at(25), 1.5, 1e-12);
	EXPECT_NEAR(t.at(99), 0.0, 0.0);
	EXPECT_NEAR(t.maximum(), 3.0, 0.0);
}
