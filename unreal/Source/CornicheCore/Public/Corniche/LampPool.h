// The lamps of the streets. There are thousands of them, and the engine lights a scene well with a few dozen lights: the lamps nearest to the eye become lights of the engine, with shadows, and
// Shaders/Lamps.hlsl lights the streets with all the others, in one pass over the picture. Both share each lamp by the same weight: nothing shows when one takes over from the other.
// Game thread, once per picture, no allocation.
#pragma once

#include "Corniche/Math.h"

namespace corniche
{
/** One lamp, as Pipeline/corniche_world/lamps.py lists it in lamps.bin. */
struct StreetLamp
{
	Vec3 place{};                    // metres, core axes
	Vec3 colour{1.0, 1.0, 1.0};
	Real candelas = 0.0;
	Real outer = -2.0, inner = -2.0; // edges of the cone, cosines from straight down; -2: shines all around
	Real reach = 0.0;                // metres
	bool always = false;             // by day as well, in a tunnel
	bool real = false;               // may have a light of the engine

	bool cone() const { return outer > -1.0; }
};

inline constexpr int kLampStride = 11;
/** Rows of lamps.bin to lamps. */
CORNICHECORE_API void convertLamps(const float* rows, int count, StreetLamp* out);

struct LampBudget
{
	int lights = 16;                 // of the engine
	int shadows = 6;                 // how many of them throw one
	Real reach = 70.0;               // metres from the eye
};

class CORNICHECORE_API LampPool
{
public:
	static constexpr int kMost = 48;

	/** One light of the engine. */
	struct Slot
	{
		int lamp = -1;               // the one it stands for; none below zero
		Real distance = 0.0;
		Real weight = 0.0;           // its share of the light of the lamp
		bool shadow = false;
	};

	/** The list stays with the caller. */
	void setup(const StreetLamp* inLamps, int inCount);
	void setBudget(const LampBudget& wanted);
	/** `lit`: how much the lamps of the streets are on, 0 by day. */
	void update(const Vec3& eye, Real lit);

	const Slot& slot(int i) const { return slots[static_cast<std::size_t>(i)]; }
	const StreetLamp& lamp(int i) const { return lamps[i]; }
	/** Metres from the eye at which no lamp is a real light any more: what the pass has to know. */
	Real reach() const { return shownReach; }
	/** False when the pass has nothing to light: by day, far from any tunnel. */
	bool needed() const { return passNeeded; }

	/** The same as LampReal in Shaders/Street.hlsl. */
	static Real weight(Real distance, Real reach) { return 1.0 - smoothStep(0.72, 1.0, distance / std::max(reach, 0.01)); }

private:
	struct Candidate
	{
		int lamp = -1;
		Real distance = 0.0;
	};
	void search(const Vec3& eye, bool night);
	void share();

	static constexpr std::size_t kRoom = 1024;
	const StreetLamp* lamps = nullptr;
	int count = 0;
	LampBudget budget;
	std::array<Slot, kMost> slots{};
	/** All lamps that can matter until the eye has gone kStride further. */
	std::array<Candidate, kRoom> around{};
	std::size_t aroundCount = 0;
	Vec3 searchedAt{};
	Real shownReach = 0.0;
	bool searched = false, searchedByNight = false, passNeeded = false;
};
} // namespace corniche
