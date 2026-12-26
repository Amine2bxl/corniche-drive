// The real road of the game as ground for the tests: 23.5 km from the IGN survey, read from the same file as the web version.
#pragma once

#include "Corniche/Driver.h"
#include "TestHost.h"

#include <cstdio>
#include <string>
#include <vector>

struct RoadData
{
	std::vector<corniche::RoutePoint> points;
	corniche::Route route;

	bool load()
	{
		const std::string path = std::string(CORNICHE_REPO) + "/assets/world/road.bin";
		std::FILE* file = std::fopen(path.c_str(), "rb");
		if (!file) return false;
		std::fseek(file, 0, SEEK_END);
		const auto bytes = static_cast<std::size_t>(std::ftell(file));
		std::fseek(file, 0, SEEK_SET);
		std::vector<float> samples(bytes / sizeof(float));
		const std::size_t got = std::fread(samples.data(), sizeof(float), samples.size(), file);
		std::fclose(file);
		if (got != samples.size() || samples.empty()) return false;
		const int count = static_cast<int>(samples.size()) / corniche::kRoadStride;
		points.resize(static_cast<std::size_t>(count));
		const double length = corniche::convertRoadSamples(samples.data(), count, true, points.data());
		route = corniche::Route(points.data(), count, length, true);
		return true;
	}

	/** Ground under a point: the plane of the road there, continued sideways. */
	corniche::GroundSample ground(const corniche::Vec3& p, int& hint, double water) const
	{
		using namespace corniche;
		const Route::Projection q = route.project(p, hint);
		hint = q.index;
		const RoutePoint r = route.at(q.distance);
		GroundSample g;
		g.hit = true;
		g.point = r.position + r.left * q.lateral;
		g.normal = normalized(cross(r.tangent, r.left));
		g.surface = std::abs(q.lateral) < 0.5 * r.width ? SurfaceKind::Asphalt : SurfaceKind::Gravel;
		g.waterMm = r.tunnel ? 0.0 : water;
		return g;
	}
};
