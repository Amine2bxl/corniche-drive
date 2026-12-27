// The views of the car. Everything that moves a camera is worked out here, away from the engine, because a camera that shakes when pictures come at an uneven pace ruins
// the smoothest simulation: Tests/Core checks that the view does not depend on the frame rate.
#pragma once

#include "Corniche/Math.h"

namespace corniche
{
enum class CameraView : unsigned char { Chase, Cockpit, Hood, Front, Rear, Orbit, Count };

/** Follows a value with a delay `tau`. Exact for a target that moves steadily: the distance to it does not change with the time between two pictures. */
struct Follower
{
	Real value = 0.0, last = 0.0;
	bool started = false;

	Real follow(Real target, Real tau, Real dt)
	{
		if (!started || dt <= 0.0) { if (!started) value = target; last = target; started = true; return value; }
		const Real rate = (target - last) / dt;
		value = target - rate * tau + (value - last + rate * tau) * std::exp(-dt / tau);
		last = target;
		return value;
	}
};

/** A mass on a spring with a damper, pulled towards a target. Solved exactly over each picture. */
struct Spring
{
	Real value = 0.0, speed = 0.0;
	/** `hertz` of the free movement, `damping` below one lets it overshoot. */
	Real follow(Real target, Real hertz, Real damping, Real dt);
};

/** Where the cameras of a car sit: metres, car axes, from the point of the road between the axles. */
struct CameraSpec
{
	Real distance = 5.4, height = 1.6, aim = 0.9; // chase
	Vec3 eye{-0.1, 0.37, 1.1};       // of the driver
	Vec3 gaze{1.3, 0.35, 0.95};      // a point he looks at when he goes straight on
	Vec3 hood{1.4, 0.0, 1.1}, front{2.6, 0.0, 0.45}, rear{-2.6, 0.0, 0.75};
	Real length = 5.0, width = 2.0, roof = 1.4;
};

struct CameraInput
{
	Vec3 position{};                 // of the car as it will be shown, at the point between the axles
	Quat rotation{};
	Vec3 velocity{};                 // m/s, world axes
	Vec3 acceleration{};             // m/s², car axes, without gravity
	Real yawRate = 0.0;
	Real stickX = 0.0, stickY = 0.0; // held, -1 to 1, right and up
	Real dragX = 0.0, dragY = 0.0;   // added up, rad, right and up
	Real zoom = 0.0;                 // steps of the wheel since the last picture, positive goes away
	bool lookBack = false;
};

struct CameraPose
{
	Vec3 position{};
	Quat rotation{};                 // x forward, y left, z up
	Real verticalFov = 50.0;         // degrees
	Vec3 pivot{};                    // must stay in sight: nothing solid may come between it and the camera
	bool inside = false;             // the listener sits in the cabin
	bool cut = false;                // the view jumped: nothing may be blended with the last picture
};

class CORNICHECORE_API CameraRig
{
public:
	void setup(const CameraSpec& inSpec) { spec = inSpec; restart = true; }
	void use(CameraView view) { restart = restart || view != current; current = view; }
	CameraView view() const { return current; }
	/** After a teleport. */
	void cut() { restart = true; }

	/** Once per picture, after the car has moved. */
	const CameraPose& update(const CameraInput& input, Real dt);
	/** `clear`: metres free of obstacles from the pivot towards the camera. The camera comes in at once and goes back out gently. */
	const CameraPose& hold(Real clear);

private:
	void chase(const CameraInput& input, Real speed, Real dt);
	void cockpit(const CameraInput& input, Real speed, Real dt);
	void mounted(const CameraInput& input, Real speed);
	void orbit(const CameraInput& input, Real dt);
	void aimAt(const Vec3& target, const Vec3& up);

	CameraSpec spec;
	CameraView current = CameraView::Chase;
	CameraPose pose;
	bool restart = true;
	Real lastDt = 0.0;

	Real turn = 0.0, tilt = 0.0, untouched = 9.0; // of the mouse
	Follower stickTurn, stickTilt, push, heading, slope, height, fov;
	Real wantedHeading = 0.0;
	Spring headX, headY, headZ;
	Follower gaze;
	Real away = 1.0, orbitTurn = 2.5, orbitTilt = 0.22, orbitAway = 6.2;
	Follower orbitDistance;
	Real share = 1.0;
	Real clock = 0.0;
};

/** Cameras of the two cars. */
CORNICHECORE_API CameraSpec makeRS6Cameras();
CORNICHECORE_API CameraSpec makeSVJCameras();
} // namespace corniche
