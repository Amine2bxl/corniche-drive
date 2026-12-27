// The real road as ground for the tests: 23.5 km with the bumps, the banking and the crown that the laser survey of IGN measured (made by Pipeline/corniche_world/route.py).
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
		const std::string path = std::string(CORNICHE_REPO) + "/unreal/Data/route.bin";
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
		// Between two samples the surface is a curve, as in the mesh, not a chord: a chord would give a knock every two metres.
		const int i = q.distance >= points[static_cast<std::size_t>(q.index)].distance ? q.index : route.wrapIndex(q.index - 1);
		const auto height = [&](int j) { return points[static_cast<std::size_t>(route.wrapIndex(i + j))].position.z; };
		const double t = saturate(route.gap(points[static_cast<std::size_t>(i)].distance, q.distance) / 2.0), a = height(-1), b = height(0), c = height(1), d = height(2);
		const double curve = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
		GroundSample g;
		g.hit = true;
		g.point = r.position + r.left * q.lateral + Vec3{0, 0, curve - mix(b, c, t)};
		g.normal = normalized(cross(r.tangent, r.left));
		g.surface = std::abs(q.lateral) < 0.5 * r.width ? SurfaceKind::Asphalt : SurfaceKind::Gravel;
		g.waterMm = r.tunnel ? 0.0 : water;
		return g;
	}
};
