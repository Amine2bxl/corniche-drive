// The wheels of the simulation must stand in the arches of the meshes: Data/cars.json, which the car pipeline reads, against the vehicle specifications.
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <string>

#include "Check.h"
#include "Corniche/PoseHistory.h"
#include "Corniche/VehicleSpec.h"

using namespace corniche;

namespace
{
/** The numbers that follow a key after a place in a JSON text: enough for a file whose layout we keep ourselves. */
struct Reader
{
	std::string text;
	std::size_t at = 0;

	bool find(const char* key)
	{
		const std::size_t found = text.find("\"" + std::string(key) + "\"", at);
		if (found == std::string::npos) return false;
		at = text.find(':', found) + 1;
		return true;
	}
	double number()
	{
		at = text.find_first_of("-0123456789", at);
		char* end = nullptr;
		const double value = std::strtod(text.c_str() + at, &end);
		at = static_cast<std::size_t>(end - text.c_str());
		return value;
	}
};

void compare(const char* name, const VehicleSpec& spec)
{
	std::ifstream file(std::string(CORNICHE_REPO) + "/unreal/Data/cars.json");
	std::stringstream all;
	all << file.rdbuf();
	Reader json{all.str()};
	EXPECT(json.find(name));
	EXPECT(json.find("wheelbase"));
	EXPECT_NEAR(json.number(), spec.wheelbase, 1e-9);
	for (int axle = 0; axle < 2; ++axle)
	{
		EXPECT(json.find("track"));
		EXPECT_NEAR(json.number(), spec.axles[static_cast<std::size_t>(axle)].track, 1e-9);
		EXPECT(json.find("hub"));
		const double hub = json.number();
		EXPECT(json.find("tyre"));
		const double width = json.number() / 1000.0, height = json.number() / 100.0, rim = json.number() * 0.0254;
		const TyreSpec& tyre = spec.axles[static_cast<std::size_t>(axle)].tyre;
		EXPECT_NEAR(width, tyre.width, 1e-9);
		EXPECT_NEAR(0.5 * rim + width * height, tyre.radius, 1e-6);
		for (int side = 0; side < 2; ++side)
		{
			const WheelPose drawn = wheelPose(spec, 2 * axle + side, VisualWheel{});
			EXPECT_NEAR(drawn.position.z, hub, 0.0006);
			EXPECT_NEAR(std::abs(drawn.position.y), 0.5 * spec.axles[static_cast<std::size_t>(axle)].track, 1e-9);
		}
	}
}
} // namespace

TEST("meshes of the cars and simulation agree on the wheels")
{
	compare("RS6", makeRS6());
	compare("SVJ", makeSVJ());
}
