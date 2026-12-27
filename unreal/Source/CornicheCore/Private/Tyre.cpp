#include "Corniche/Tyre.h"

namespace corniche
{
namespace
{
/** Magic Formula with unit slope at the origin and unit peak. */
Real normalisedCurve(Real slip, Real shape, Real curvature)
{
	const Real b = slip / shape;
	return std::sin(shape * std::atan(b - curvature * (b - std::atan(b))));
}
} // namespace

Real Tyre::temperatureGrip(const TyreSpec& spec, Real temperature)
{
	// A hot tyre goes off a little faster than a cold one comes in.
	const Real span = temperature > spec.bestTemperature ? spec.temperatureSpan * 0.85 : spec.temperatureSpan;
	const Real d = (temperature - spec.bestTemperature) / span;
	return spec.coldGrip + (1.0 - spec.coldGrip) * std::exp(-d * d);
}

Real Tyre::wetGrip(const TyreSpec& spec, SurfaceKind surface, Real waterMm, Real speed, Real load, Real& outAquaplaning)
{
	outAquaplaning = 0.0;
	if (waterMm <= 0.0) return 1.0;

	// A film of 0.2 mm is enough to lose most of the dry grip: the rubber no longer touches the finest grain of the road.
	const Real share = clampReal(surfaceProperties(surface).wetShare * spec.wetFactor, 0.2, 1.0);
	const Real film = mix(1.0, share, smoothStep(0.0, 0.25, waterMm));

	// Horne's law gives the speed at which water at tyre pressure carries the load. The tread drains part of the water first.
	const Real loadRatio = clampReal(load / spec.nominalLoad, 0.3, 2.0);
	const Real critical = 6.35 * std::sqrt(spec.pressureKpa) / 3.6 * 1.18 * std::pow(loadRatio, 0.2);
	const Real undrained = saturate((waterMm - 0.12 * spec.treadDepthMm) / 2.5);
	outAquaplaning = undrained * smoothStep(0.62 * critical, 1.12 * critical, std::abs(speed));
	return film * (1.0 - 0.92 * outAquaplaning);
}

void Tyre::steadyForces(const TyreSpec& spec, Real load, Real kappa, Real tanAlpha, Real camber, Real frictionScale, Real stiffnessScale, Real slideSpeed,
                        Real& outFx, Real& outFy, Real& outAligning, Real& outSaturation)
{
	outFx = outFy = outAligning = outSaturation = 0.0;
	if (load <= 1.0) return;

	const Real over = load / spec.nominalLoad - 1.0;
	// Sliding rubber loses friction as it heats and as the sliding speed grows.
	const Real sliding = 1.0 / (1.0 + 0.0025 * std::abs(slideSpeed));
	const Real muX = std::max(0.05, spec.gripX * (1.0 - spec.loadLossX * over) * frictionScale * sliding);
	const Real muY = std::max(0.05, spec.gripY * (1.0 - spec.loadLossY * over) * frictionScale * sliding * (1.0 - 2.2 * square(camber)));

	const Real kx = spec.slipStiffness * load * (1.0 - 0.10 * clampReal(over, -1.0, 2.0)) * stiffnessScale;
	// Cornering stiffness grows with load, then levels off.
	const Real peakLoad = spec.corneringLoadPeak * spec.nominalLoad;
	const Real norm = std::sin(2.0 * std::atan(1.0 / spec.corneringLoadPeak));
	const Real ky = spec.corneringStiffness * spec.nominalLoad * std::sin(2.0 * std::atan(load / peakLoad)) / norm * stiffnessScale;

	const Real lateralSlip = tanAlpha + spec.camberThrust * load * std::sin(camber) / ky;
	const Real nx = kx * kappa / (muX * load);
	const Real ny = ky * lateralSlip / (muY * load);
	const Real n = std::sqrt(nx * nx + ny * ny);
	if (n < 1e-9) return;

	const Real cx = nx / n, cy = ny / n;
	const Real shape = spec.shapeX * cx * cx + spec.shapeY * cy * cy;
	const Real curvature = spec.curveX * cx * cx + spec.curveY * cy * cy;
	const Real f = normalisedCurve(n, shape, curvature);
	outFx = f * muX * load * cx;
	outFy = f * muY * load * cy;

	// The pneumatic trail collapses as the rear of the contact patch starts to slide: this is what makes the steering go light before the front lets go.
	const Real peakSlip = shape * std::tan(0.5 * kPi / shape);
	outSaturation = n / peakSlip;
	const Real trailShape = std::cos(1.15 * std::atan(1.6 * outSaturation));
	const Real trail = spec.trail * std::sqrt(load / spec.nominalLoad) * std::max(-0.06, trailShape);
	outAligning = -trail * outFy;
}

void Tyre::step(const TyreSpec& spec, TyreState& state, const TyreContact& contact, Real dt)
{
	if (contact.load <= 1.0)
	{
		// In the air the carcass springs back in a few hundredths of a second.
		const Real k = lagFactor(dt, 0.03);
		state.kappa -= state.kappa * k;
		state.tanAlpha -= state.tanAlpha * k;
		state.fx = state.fy = state.aligning = state.saturation = state.slidePower = state.aquaplaning = 0.0;
		state.slideSpeed = 0.0;
		return;
	}

	const SurfaceProperties& surface = surfaceProperties(contact.surface);
	const Real speed = std::abs(contact.vx);
	const Real slideX = contact.rollingSpeed - contact.vx; // positive when the wheel drives
	const Real slideY = -contact.vy;

	const Real loadRatio = clampReal(contact.load / spec.nominalLoad, 0.15, 3.0);
	const Real softness = 1.0 / std::max(0.25, surface.stiffness);
	const Real lx = std::max(0.075, spec.relaxationX * (0.55 + 0.45 * loadRatio)) * softness;
	const Real ly = std::max(0.12, spec.relaxationY * (0.45 + 0.55 * loadRatio)) * softness;

	// Relaxation, solved implicitly: L ds/dt + |vx| s = slip speed. Finite at a standstill, where the tyre becomes a plain spring.
	state.kappa = (state.kappa + dt * slideX / lx) / (1.0 + dt * speed / lx);
	state.tanAlpha = (state.tanAlpha + dt * slideY / ly) / (1.0 + dt * speed / ly);

	// At walking pace the spring must not wind up beyond what the grip can hold, or it would take metres to unwind.
	const Real roll = smoothStep(1.0, 5.0, speed);
	const Real capX = mix(0.32 * softness, 4.0, roll), capY = mix(0.34 * softness, 4.0, roll);
	state.kappa = clampReal(state.kappa, -capX, capX);
	state.tanAlpha = clampReal(state.tanAlpha, -capY, capY);

	// Damping of that spring close to a standstill (Pacejka, section 8.6).
	const Real still = 1.0 - smoothStep(0.0, 2.6, speed);
	const Real kappa = state.kappa + still * 0.022 * slideX;
	const Real tanAlpha = state.tanAlpha + still * 0.030 * slideY;

	Real aquaplaning = 0.0;
	const Real wet = wetGrip(spec, contact.surface, contact.waterMm, contact.vx, contact.load, aquaplaning);
	const Real friction = surface.grip * wet * temperatureGrip(spec, 0.65 * state.surfaceTemperature + 0.35 * state.bodyTemperature);
	state.slideSpeed = std::sqrt(square(slideX) + square(slideY));

	steadyForces(spec, contact.load, kappa, tanAlpha, contact.camber, friction, surface.stiffness, state.slideSpeed, state.fx, state.fy, state.aligning, state.saturation);
	state.aquaplaning = aquaplaning;
	state.grip = friction * std::max(spec.gripX, spec.gripY);
	state.slidePower = std::abs(state.fx * slideX) + std::abs(state.fy * slideY);
}

void Tyre::stepTemperature(const TyreSpec& spec, TyreState& state, Real speed, Real load, Real airTemperature, Real roadTemperature, Real waterMm, Real dt)
{
	const Real area = kTwoPi * spec.radius * spec.width;
	const Real surfaceCapacity = 1120.0 * 1900.0 * area * 0.0016; // the rubber that heat reaches within a few seconds
	const Real bodyCapacity = 1120.0 * 1750.0 * area * 0.0110;
	const Real rolling = std::abs(speed);

	const Real wetness = saturate(waterMm / 0.5);
	const Real contactShare = saturate(load / spec.nominalLoad) * saturate(rolling / 3.0 + 0.15);
	const Real toRoad = (75.0 + 240.0 * wetness) * contactShare * (spec.width / 0.285);
	const Real toAir = (9.0 + 3.2 * std::pow(rolling, 0.78)) * area * (1.0 + 2.5 * wetness);
	const Real inside = 62.0 * (spec.width / 0.285);

	const Real slip = 0.46 * state.slidePower;                          // the rest heats the road
	const Real flex = spec.rollingResistance * load * rolling * 0.85;   // hysteresis of the carcass

	const Real roadPull = waterMm > 0.05 ? mix(roadTemperature, std::min(roadTemperature, airTemperature), wetness) : roadTemperature;
	const Real surfaceFlow = slip + inside * (state.bodyTemperature - state.surfaceTemperature) + toRoad * (roadPull - state.surfaceTemperature) + toAir * (airTemperature - state.surfaceTemperature);
	const Real bodyFlow = flex + inside * (state.surfaceTemperature - state.bodyTemperature) + 4.0 * (airTemperature - state.bodyTemperature);
	// Implicit in the outgoing terms: stable for any step.
	const Real surfaceStiffness = (inside + toRoad + toAir) / surfaceCapacity, bodyStiffness = (inside + 4.0) / bodyCapacity;
	state.surfaceTemperature += dt * surfaceFlow / surfaceCapacity / (1.0 + dt * surfaceStiffness);
	state.bodyTemperature += dt * bodyFlow / bodyCapacity / (1.0 + dt * bodyStiffness);
	state.surfaceTemperature = clampReal(state.surfaceTemperature, -40.0, 320.0);
	state.bodyTemperature = clampReal(state.bodyTemperature, -40.0, 220.0);
}
} // namespace corniche
