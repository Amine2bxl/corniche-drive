// The reader of the editor module on files written by Pipeline/corniche_world/glb.py.
#include "Check.h"
#include "Glb.h"

#include <cstdio>
#include <filesystem>
#include <random>
#include <string>
#include <vector>

namespace
{
std::vector<std::uint8_t> load(const std::string& path)
{
	std::vector<std::uint8_t> bytes;
	std::FILE* file = std::fopen(path.c_str(), "rb");
	if (!file) return bytes;
	std::fseek(file, 0, SEEK_END);
	bytes.resize(static_cast<std::size_t>(std::ftell(file)));
	std::fseek(file, 0, SEEK_SET);
	const std::size_t got = std::fread(bytes.data(), 1, bytes.size(), file);
	std::fclose(file);
	bytes.resize(got);
	return bytes;
}

const std::string kFixture = std::string(CORNICHE_REPO) + "/unreal/Tests/Core/data/box.glb";
} // namespace

TEST("import: reads what the pipeline writes")
{
	const std::vector<std::uint8_t> bytes = load(kFixture);
	std::vector<corniche::glb::Shape> shapes;
	const std::string wrong = corniche::glb::read(bytes, shapes);
	EXPECT(wrong.empty());
	EXPECT(shapes.size() == 2);
	if (shapes.size() != 2) return;
	const corniche::glb::Shape &box = shapes[0], &ground = shapes[1];
	EXPECT(box.name == "SM_Box" && ground.name == "COL_Box");
	EXPECT_NEAR(box.place[0], 10.0, 1e-6);
	EXPECT_NEAR(box.place[1], 2.0, 1e-6);
	EXPECT_NEAR(box.place[2], -5.0, 1e-6);
	EXPECT(box.points() == 28 && box.triangles() == 14 && box.uvs.size() == 2 && box.colours.size() == 4 * 28);
	EXPECT(box.parts.size() == 2 && box.parts[1].material == "Stone" && box.parts[1].indices.size() == 36);
	EXPECT(ground.points() == 4 && ground.colours.empty() && ground.uvs.size() == 1 && ground.parts[0].material == "Grass");
	// The painted face is the last one: its four points are red and half green.
	EXPECT(box.colours[4 * 27] == 255 && box.colours[4 * 27 + 1] == 128 && box.colours[4 * 27 + 2] == 0 && box.colours[4 * 27 + 3] == 255);
	// Triangles turn counter-clockwise seen from outside.
	for (const corniche::glb::Part& part : box.parts)
		for (std::size_t t = 0; t < part.indices.size(); t += 3)
		{
			const float *a = &box.positions[3 * part.indices[t]], *b = &box.positions[3 * part.indices[t + 1]], *c = &box.positions[3 * part.indices[t + 2]], *n = &box.normals[3 * part.indices[t]];
			const float u[3] = {b[0] - a[0], b[1] - a[1], b[2] - a[2]}, v[3] = {c[0] - a[0], c[1] - a[1], c[2] - a[2]};
			EXPECT((u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2] > 0.0f);
		}
}

TEST("import: refuses damaged files")
{
	const std::vector<std::uint8_t> bytes = load(kFixture);
	std::vector<corniche::glb::Shape> shapes;
	EXPECT(!bytes.empty());
	for (std::size_t length = 0; length < bytes.size(); length += 7)
		EXPECT(!corniche::glb::read(std::span(bytes.data(), length), shapes).empty());
	// Any damage gives an error or shapes that stay inside the file: the sanitizers watch.
	std::mt19937 chance(3);
	double sum = 0.0;
	int refused = 0;
	for (int round = 0; round < 20000; ++round)
	{
		std::vector<std::uint8_t> broken = bytes;
		for (int k = 0; k < 3; ++k) broken[chance() % broken.size()] = static_cast<std::uint8_t>(chance());
		if (!corniche::glb::read(broken, shapes).empty()) { ++refused; continue; }
		for (const corniche::glb::Shape& shape : shapes)
			for (const corniche::glb::Part& part : shape.parts)
				for (const std::uint32_t i : part.indices) sum += shape.normals[3 * i] > 0.0f ? 1.0 : 0.0;
	}
	SHOW("%d of 20000 damaged files refused", refused);
	EXPECT(sum >= 0.0);
}

TEST("import: reads the generated world")
{
	const std::filesystem::path world = std::filesystem::path(CORNICHE_REPO) / "unreal/Import/world";
	std::error_code missing;
	std::size_t files = 0, triangles = 0;
	for (const auto& entry : std::filesystem::recursive_directory_iterator(world, missing))
	{
		if (entry.path().extension() != ".glb" || files >= 400) continue;
		const std::vector<std::uint8_t> bytes = load(entry.path().string());
		std::vector<corniche::glb::Shape> shapes;
		const std::string wrong = corniche::glb::read(bytes, shapes);
		if (!wrong.empty()) std::printf("    %s: %s\n", entry.path().filename().string().c_str(), wrong.c_str());
		EXPECT(wrong.empty());
		++files;
		for (const corniche::glb::Shape& shape : shapes) triangles += shape.triangles();
	}
	SHOW("%zu files, %.1f million triangles (none when the world has not been built here)", files, static_cast<double>(triangles) * 1e-6);
}
