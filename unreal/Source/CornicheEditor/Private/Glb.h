// Meshes of a binary glTF file, as the pipelines write them (Pipeline/corniche_world/glb.py). Plain C++: Tests/Core reads the same files without the engine.
#pragma once

#include <array>
#include <cstdint>
#include <span>
#include <string>
#include <vector>

namespace corniche::glb
{
struct Part
{
	std::string material;
	std::span<const std::uint32_t> indices;
};

struct Shape
{
	std::string name;
	std::array<float, 3> place{};            // where its origin stands in the world, metres, y up
	std::span<const float> positions;        // three for each point
	std::span<const float> normals;          // three for each point
	std::vector<std::span<const float>> uvs; // two for each point
	std::span<const std::uint8_t> colours;   // four for each point, or none
	std::vector<Part> parts;

	std::size_t points() const { return positions.size() / 3; }
	std::size_t triangles() const;
};

/** Fills `out` with views into `bytes`, which must live as long and start on a multiple of four. Returns nothing, or what is wrong with the file. */
std::string read(std::span<const std::uint8_t> bytes, std::vector<Shape>& out);
} // namespace corniche::glb
