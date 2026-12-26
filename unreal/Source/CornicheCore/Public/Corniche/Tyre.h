// Tyre: steady force curves of the Magic Formula family, joined for combined slip by the normalised slip method (Radt and Milliken), with first-order relaxation,
// load sensitivity, camber thrust, self-aligning torque, a two-layer thermal model, wet grip and aquaplaning.
// Reference for the formulation: H. B. Pacejka, "Tire and Vehicle Dynamics", 3rd edition, chapters 1, 4 and 7.
#pragma once

#include "Corniche/Surface.h"

namespace corniche
{
struct TyreSpec
{
	Real radius = 0.35;          // unloaded, metres
	Real width = 0.285;          // tread, metres
	Real sidewall = 0.085;       // metres, before the rim touches
	Real inertia = 1.6;          // complete wheel with disc, kg m²
	Real verticalStiffness = 3.1e5; // N/m
	Real verticalDamping = 550.0;   // N s/m
	Real pressureKpa = 240.0;

	Real nominalLoad = 5000.0;
	Real gripX = 1.20, gripY = 1.15;     // peak friction at nominal load, tyre in its working range
	Real loadLossX = 0.075, loadLossY = 0.095; // friction lost per nominal load added
	Real slipStiffness = 26.0;           // dFx/dkappa per newton of load, at nominal load
	Real corneringStiffness = 21.0;      // dFy/dalpha (per radian) per newton of load, at nominal load
	Real corneringLoadPeak = 2.4;        // load, in nominal loads, at which cornering stiffness stops growing
	Real shapeX = 1.60, curveX = 0.05;   // C and E of the Magic Formula
	Real shapeY = 1.36, curveY = -0.35;
	Real camberThrust = 0.85;            // Fy per newton of load and radian of camber
	Real relaxationX = 0.12, relaxationY = 0.42; // metres at nominal load
	Real trail = 0.032;                  // pneumatic trail at small slip, nominal load, metres
	Real rollingResistance = 0.0105;

	Real bestTemperature = 85.0;   // degrees C
	Real temperatureSpan = 62.0;   // half width of the working range
	Real coldGrip = 0.80;          // friction left far outside the working range
	Real wetFactor = 1.0;          // multiplies the wet share of the surface: tread design
	Real treadDepthMm = 7.0;
};

struct TyreState
{
	Real kappa = 0.0;     // relaxed longitudinal slip
	Real tanAlpha = 0.0;  // relaxed lateral slip
	Real surfaceTemperature = 60.0;
	Real bodyTemperature = 60.0;

	// Last computed, read by assists, sound and effects.
	Real fx = 0.0, fy = 0.0, aligning = 0.0;
	Real saturation = 0.0;   // 1 at the grip peak, more beyond it
	Real slideSpeed = 0.0;   // m/s of rubber over road
	Real slidePower = 0.0;   // W turned into heat and smoke
	Real aquaplaning = 0.0;  // share of the contact carried by water
	Real grip = 1.0;         // friction coefficient available right now
};

/** Kinematics of the contact patch for one sub-step. */
struct TyreContact
{
	Real load = 0.0;       // N, along the road normal
	Real vx = 0.0;         // m/s, wheel heading
	Real vy = 0.0;         // m/s, to the left
	Real rollingSpeed = 0.0; // m/s, wheel speed times effective radius
	Real camber = 0.0;     // rad to the road, positive when the top leans left
	SurfaceKind surface = SurfaceKind::Asphalt;
	Real waterMm = 0.0;
};

class CORNICHECORE_API Tyre
{
public:
	/** Advances relaxation, then writes the forces that the road applies to the wheel into `state`. */
	static void step(const TyreSpec& spec, TyreState& state, const TyreContact& contact, Real dt);

	/** Heat balance. Called once per tick: temperatures move over seconds. */
	static void stepTemperature(const TyreSpec& spec, TyreState& state, Real speed, Real load, Real airTemperature, Real roadTemperature, Real waterMm, Real dt);

	/** Friction multiplier for a tread temperature. */
	static Real temperatureGrip(const TyreSpec& spec, Real temperature);

	/** Friction multiplier of a wet road, and share of the contact floating on water. */
	static Real wetGrip(const TyreSpec& spec, SurfaceKind surface, Real waterMm, Real speed, Real load, Real& outAquaplaning);

	/** Steady forces for given slips. Exposed for tests and for the driver model. */
	static void steadyForces(const TyreSpec& spec, Real load, Real kappa, Real tanAlpha, Real camber, Real frictionScale, Real stiffnessScale, Real slideSpeed,
	                         Real& outFx, Real& outFy, Real& outAligning, Real& outSaturation);
};
} // namespace corniche
