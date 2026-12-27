#include "Corniche/Powertrain.h"

namespace corniche
{
namespace
{
constexpr Real kLocked = 1.0e6; // Nm: a constraint that never slips
constexpr int kEngine = 0, kInput = 1, kOutput = 2, kWheel0 = 3;
constexpr int kIterations = 26;
// A starter turns a warm engine at about 250 rpm for half a second before the first cylinders fire; the engine then runs up and settles.
constexpr Real kStarterTorque = 110.0, kStarterRpm = 360.0, kCranking = 0.55, kFirstTurns = 0.30, kSettling = 0.9;
} // namespace

void Powertrain::setup(const VehicleSpec& inSpec)
{
	spec = &inSpec;
	reset(0.0);
}

Real Powertrain::overallRatio(int gear) const
{
	const GearboxSpec& g = spec->gearbox;
	if (gear == 0) return 0.0;
	const Real ratio = gear < 0 ? -g.reverse : g.ratios[static_cast<std::size_t>(std::min(gear, g.gears) - 1)];
	return ratio * g.finalDrive;
}

Real Powertrain::frictionTorque(Real rpm) const
{
	const EngineSpec& e = spec->engine;
	const Real n = std::max(0.0, rpm) / 1000.0;
	return e.frictionA + e.frictionB * n + e.frictionC * n * n;
}

Real Powertrain::roadRpm(int gear, Real speed) const { return std::abs(speed) / spec->axles[1].tyre.radius * std::abs(overallRatio(gear)) * kRadPerSecToRpm; }

void Powertrain::reset(Real speed)
{
	s = PowertrainState{};
	for (Row& r : rows) r = Row{};
	shiftClock = shiftLength = capacityA = capacityB = matchSpeed = limiterClock = idleIntegral = clutchFeed = 0.0;
	torqueCut = 1.0;
	starterClock = 0.0;
	sinceStart = 60.0;
	sinceShift = sinceDown = sinceLift = 10.0;
	clutchLocked = downshift = false;
	gearA = gearB = 0;

	for (int i = 0; i < kWheels; ++i) s.wheelSpeed[static_cast<std::size_t>(i)] = speed / spec->axleOf(i).tyre.radius;
	int gear = 1;
	while (gear < spec->gearbox.gears && roadRpm(gear, speed) > 0.55 * spec->engine.limiterRpm) ++gear;
	s.gear = s.targetGear = gearA = speed > 0.5 ? gear : 1;
	capacityA = kLocked;
	s.outputSpeed = speed / spec->axles[1].tyre.radius * spec->gearbox.finalDrive;
	s.inputSpeed = s.outputSpeed * spec->gearbox.ratios[static_cast<std::size_t>(s.gear - 1)];
	const Real idle = spec->engine.idleRpm / kRadPerSecToRpm;
	s.engineSpeed = std::max(idle, s.inputSpeed);
	clutchLocked = s.inputSpeed > 1.2 * idle;
	s.lockUp = clutchLocked ? 1.0 : 0.0;
	clutchFeed = clutchLocked ? spec->gearbox.clutchCapacity : 0.0;
}

void Powertrain::requestGear(int gear)
{
	if (gear == s.gear || s.shifting) return;
	const GearboxSpec& g = spec->gearbox;
	if (gear > g.gears || gear < -1) return;
	s.targetGear = gear;
	s.shifting = true;
	shiftClock = 0.0;
	downshift = gear > 0 && s.gear > 0 && gear < s.gear;
	gearA = s.gear;
	gearB = gear;
	handover = s.clutchTorque;
}

void Powertrain::chooseGear(const PowertrainInput& in, Real dt)
{
	sinceShift += dt;
	sinceDown += dt;
	sinceLift = in.throttle > 0.05 && in.brakePedal < 0.05 ? sinceLift + dt : 0.0;
	if (s.shifting) return;
	const Real limiter = spec->engine.limiterRpm, idle = spec->engine.idleRpm;
	const int gears = spec->gearbox.gears;

	if (in.selector == Selector::Neutral) { if (s.gear != 0) requestGear(0); return; }
	if (in.selector == Selector::Reverse) { if (s.gear != -1 && in.speed < 0.8) requestGear(-1); return; }
	if (s.gear <= 0)
	{
		if (in.speed < -0.8) return;
		int gear = 1;
		while (gear < gears && roadRpm(gear, in.speed) > 0.62 * limiter) ++gear;
		requestGear(gear);
		return;
	}

	const Real rpm = s.engineSpeed * kRadPerSecToRpm;
	const bool upSafe = s.gear < gears;
	const bool downSafe = s.gear > 1 && roadRpm(s.gear - 1, in.speed) < 0.985 * limiter;
	if (in.shiftUp && upSafe) { requestGear(s.gear + 1); return; }
	if (in.shiftDown && downSafe) { requestGear(s.gear - 1); return; }

	if (in.selector == Selector::Manual)
	{
		// The box only protects the engine from stalling.
		if (s.gear > 1 && roadRpm(s.gear, in.speed) < 1.05 * idle) requestGear(s.gear - 1);
		return;
	}

	const auto m = static_cast<std::size_t>(in.mode);
	constexpr std::array<Real, kModes> kUpLow{0.29, 0.40, 0.62}, kDownLow{0.17, 0.24, 0.36}, kDownBrake{0.19, 0.36, 0.50};
	const Real load = smoothStep(0.15, 0.95, in.throttle);
	const Real up = limiter * mix(kUpLow[m], 0.985, load);
	// At full throttle the kick-down goes as low as the engine allows without shifting straight back up.
	Real down = limiter * mix(kDownLow[m], 0.52, smoothStep(0.55, 0.98, in.throttle));
	if (in.brakePedal > 0.12) down = std::max(down, limiter * kDownBrake[m]);

	const Real road = roadRpm(s.gear, in.speed);
	// Reasons to keep the gear: a bend, a downshift that has only just served, and in the sporty modes a driver who lifts or brakes and will want the engine again.
	constexpr std::array<Real, kModes> kHoldAfterDown{0.9, 2.2, 3.5}, kHoldAfterLift{0.0, 0.8, 1.6};
	const bool keep = rpm < 0.93 * limiter && ((std::abs(in.lateralAcceleration) > 3.5 && in.throttle < 0.7) || sinceDown < kHoldAfterDown[m] || sinceLift < kHoldAfterLift[m]);
	if (upSafe && rpm > up && sinceShift > 0.30 && !keep && in.brakePedal < 0.05 && road > 0.55 * up)
	{
		// Not if the next gear would call for this one again at once.
		if (roadRpm(s.gear + 1, in.speed) > 1.04 * limiter * kDownLow[m] || load > 0.5) requestGear(s.gear + 1);
		return;
	}
	if (s.gear > 1 && road < down && sinceShift > 0.35)
	{
		int gear = s.gear - 1;
		while (in.throttle > 0.9 && gear > 1 && roadRpm(gear, in.speed) < down && roadRpm(gear - 1, in.speed) < 0.84 * limiter) --gear;
		if (roadRpm(gear, in.speed) < 0.88 * std::max(up, 0.5 * limiter)) requestGear(gear);
	}
}

void Powertrain::updateGearbox(const PowertrainInput& in, Real dt)
{
	const GearboxSpec& g = spec->gearbox;
	torqueCut = 1.0;
	matchSpeed = 0.0;
	if (!s.shifting)
	{
		gearA = s.gear;
		gearB = 0;
		capacityA = s.gear == 0 ? 0.0 : kLocked;
		capacityB = 0.0;
		s.shiftProgress = 0.0;
		return;
	}

	const auto m = static_cast<std::size_t>(in.mode);
	shiftLength = g.shiftTime[m];
	const bool standing = std::abs(in.speed) < 1.5 || gearA <= 0 || gearB <= 0;
	if (standing) shiftLength = 0.22;
	shiftClock += dt;
	Real p = shiftClock / shiftLength;

	const Real newInput = gearB == 0 ? 0.0 : overallRatio(gearB) / g.finalDrive * s.outputSpeed;
	const Real gap = std::abs(s.inputSpeed - newInput);
	const Real idle = spec->engine.idleRpm / kRadPerSecToRpm;

	if (gearB == 0)
	{
		capacityA = kLocked * (p < 0.4 ? 1.0 : 0.0);
		capacityB = 0.0;
	}
	else if (!g.powerShift || standing)
	{
		// One clutch: cut, change, close again. The drive is open for part of the shift; that is the kick these gearboxes are known for.
		torqueCut = p < 0.25 ? 1.0 - p / 0.25 : saturate((p - 0.72) / 0.28);
		capacityA = p < 0.25 && gearA != 0 ? kLocked : 0.0;
		capacityB = p < 0.30 ? 0.0 : (p < 0.70 ? 420.0 : kLocked);
		if (p >= 0.70 && gap > 6.0 && p < 4.0) { capacityB = 900.0; shiftClock = 0.70 * shiftLength; p = 0.70; }
		if (downshift && p < 1.0) matchSpeed = std::max(idle, newInput);
	}
	else
	{
		// Two clutches: the torque is handed over, then the engine is brought to its new speed.
		const Real through = std::abs(handover) + 40.0;
		const bool pulling = handover > 0.0;
		if (!downshift)
		{
			const Real hand = smoothStep(0.0, 0.35, p);
			capacityB = hand * (1.10 * through + 60.0);
			capacityA = p < 0.35 ? (1.0 - hand) * (1.2 * through) + 1.0 : 0.0;
			if (p > 0.20) torqueCut = pulling ? 0.38 : 1.0;
		}
		else
		{
			// The old gear slips just enough for the engine to climb to the new speed.
			capacityA = gap > 8.0 && p < 2.5 ? (pulling ? 0.55 * through : 0.0) : 0.0;
			capacityB = gap > 8.0 && p < 2.5 ? 20.0 : kLocked;
			matchSpeed = std::max(idle, newInput);
		}
		if (p > 0.35 && gap < 4.0) { capacityB = kLocked; capacityA = 0.0; p = 1.0; }
		if (p >= 1.0 && gap >= 4.0 && p < 3.0) { capacityB = std::max(capacityB, 1.35 * through + 120.0); p = 0.999; }
	}

	s.shiftProgress = saturate(p);
	if (p >= 1.0)
	{
		s.gear = s.targetGear;
		s.shifting = false;
		gearA = s.gear;
		gearB = 0;
		capacityA = s.gear == 0 ? 0.0 : kLocked;
		capacityB = 0.0;
		// The impulse history belongs to the row of the new gear.
		rows[RowGearA].impulse = rows[RowGearB].impulse;
		rows[RowGearB].impulse = 0.0;
		sinceShift = 0.0;
		if (downshift) sinceDown = 0.0;
		downshift = false;
	}
}

void Powertrain::updateEngine(const PowertrainInput& in, Real demand, Real dt)
{
	const EngineSpec& e = spec->engine;
	const Real rpm = std::max(0.0, s.engineSpeed * kRadPerSecToRpm);
	const Real friction = frictionTorque(rpm);
	Real full = e.fullTorque.at(rpm);

	// On, off, and the moment between the two.
	if (!in.ignition) { s.running = false; starterClock = 0.0; }
	else if (!s.running)
	{
		starterClock += dt;
		if (starterClock > kCranking) { s.running = true; sinceStart = 0.0; starterClock = 0.0; }
	}
	else sinceStart += dt;
	s.starter = in.ignition && !s.running ? 1.0 : 0.0;
	// The first turns do not all catch.
	full *= smoothStep(-0.10, kFirstTurns, sinceStart);

	// Idle speed control. A fresh start runs faster for a moment.
	const Real idleWanted = e.idleRpm * (1.0 + 0.7 * std::exp(-sinceStart / kSettling));
	const Real idleError = (idleWanted - rpm) / e.idleRpm;
	idleIntegral = demand < 0.02 ? clampReal(idleIntegral + 1.6 * idleError * dt, 0.0, 0.35) : idleIntegral * (1.0 - lagFactor(dt, 0.4));
	const Real idleCharge = s.running && rpm < 1.6 * idleWanted ? saturate(friction / (full + friction) + 1.6 * idleError + idleIntegral) : 0.0;

	Real available = 1.0;
	if (e.turbo)
	{
		const Real tau = mix(e.spoolAt1500, e.spoolAt5000, smoothStep(1500.0, 5000.0, rpm));
		const Real wanted = saturate((demand - 0.75 * e.atmosphericShare) / (1.0 - 0.75 * e.atmosphericShare)) * smoothStep(0.8 * e.idleRpm, 1900.0, rpm);
		s.boost += (wanted - s.boost) * lagFactor(dt, wanted > s.boost ? tau : 0.30);
		available = e.atmosphericShare + (1.0 - e.atmosphericShare) * s.boost;
	}
	s.charge += (std::min(std::max(demand, idleCharge), available) - s.charge) * lagFactor(dt, e.intakeLag);

	if (demand < 0.01 && rpm > e.idleRpm + 550.0 && matchSpeed <= 0.0) s.fuelCut = true;
	if (demand > 0.02 || rpm < e.idleRpm + 250.0 || matchSpeed > 0.0) s.fuelCut = false;
	if (!s.running) s.fuelCut = true;

	limiterClock = std::max(0.0, limiterClock - dt);
	// Launch control holds the engine at its speed until the clutch has closed. A dry clutch then does the work of the traction control.
	const bool holding = in.launchArmed && in.brakePedal > 0.3 && std::abs(in.speed) < 1.0;
	const bool slipping = in.launchArmed && spec->gearbox.device == LaunchDevice::DryClutch && !clutchLocked && !s.shifting && s.gear == 1;
	const Real limit = holding || slipping ? spec->assists.launchRpm : e.limiterRpm;
	if (rpm > limit) limiterClock = holding || slipping ? 0.012 : 0.040;
	s.limiter = limiterClock > 0.0;
	const Real allowed = slipping ? 1.0 : saturate(in.torqueLimit);

	// Fuel and spark act at once, unlike the air: this is how the gearbox cuts and gives the torque back within hundredths of a second.
	s.indicatedLoad = s.fuelCut || s.limiter ? 0.0 : s.charge * (matchSpeed > 0.0 ? 1.0 : torqueCut) * allowed;
	// Friction holds an engine that stands still, it does not turn it backwards.
	s.engineTorque = s.indicatedLoad * (full + friction) - friction * std::min(1.0, 0.1 * rpm);
	if (!s.running) s.engineTorque += s.starter * kStarterTorque * std::max(0.0, 1.0 - rpm / kStarterRpm);
	else if (rpm < 0.35 * e.idleRpm) s.engineTorque += 90.0; // the starter of a car that switches itself off in town helps before the engine stalls
}

Real Powertrain::dryClutchCapacity(const PowertrainInput& in, Real dt)
{
	const GearboxSpec& g = spec->gearbox;
	const Real idle = spec->engine.idleRpm / kRadPerSecToRpm;
	Real wanted = 0.0;
	Real closing = 0.10;
	if (s.shifting)
	{
		clutchLocked = false;
		const Real p = s.shiftProgress;
		const Real closed = std::min(g.clutchCapacity, 1.45 * std::abs(handover) + 180.0);
		wanted = p < 0.25 ? closed * (1.0 - 3.8 * p) : closed * (p < 0.70 ? 0.05 : mix(0.45, 1.0, (p - 0.70) / 0.30));
		if (downshift && p < 0.98) wanted = 0.03 * g.clutchCapacity;
		if (gearA <= 0 || gearB <= 0) wanted = 0.0;
		closing = 0.012;
	}
	else if (s.gear != 0)
	{
		if (clutchLocked && s.inputSpeed < 0.92 * idle) clutchLocked = false;
		if (!clutchLocked && s.inputSpeed > 1.12 * idle && std::abs(s.engineSpeed - s.inputSpeed) < 6.0) clutchLocked = true;
		if (in.declutch) { clutchLocked = false; wanted = 0.0; }
		else if (clutchLocked) wanted = g.clutchCapacity;
		else if (s.inputSpeed > 1.35 * idle && !in.launchArmed)
		{
			// Rolling with the clutch still slipping after a shift: enough torque to bring both sides together, not enough to break the tyres loose.
			wanted = std::min(g.clutchCapacity, 1.45 * std::max(std::abs(handover), std::abs(s.engineTorque)) + 180.0);
		}
		else if (in.throttle > 0.02)
		{
			// Pulling away: the clutch carries what the engine gives and holds it at the chosen speed.
			const Real target = in.launchArmed ? 0.93 * spec->assists.launchRpm / kRadPerSecToRpm : idle * 1.25 + 170.0 * in.throttle;
			wanted = std::max(0.0, s.engineTorque + 9.0 * (s.engineSpeed - std::max(target, s.inputSpeed)));
			if (in.launchArmed) wanted = s.inputSpeed > 0.97 * target ? g.clutchCapacity : g.clutchCapacity * saturate(in.torqueLimit);
			if (in.brakePedal > 0.3) wanted = 0.0;
			closing = 0.16;
		}
	}
	clutchFeed = approach(clutchFeed, std::min(wanted, g.clutchCapacity), g.clutchCapacity * dt / (wanted > clutchFeed ? closing : 0.012));
	s.lockUp = clutchLocked ? 1.0 : saturate(clutchFeed / g.clutchCapacity);
	return clutchFeed;
}

Real Powertrain::lockUpCapacity(const PowertrainInput& in, Real dt)
{
	const GearboxSpec& g = spec->gearbox;
	const Real idle = spec->engine.idleRpm / kRadPerSecToRpm;
	const bool wanted = s.gear > 0 && s.inputSpeed > 1.9 * idle && !(in.launchArmed && in.speed < 2.0) && !in.declutch;
	s.lockUp = approach(s.lockUp, wanted ? 1.0 : 0.0, dt / (wanted ? 0.35 : 0.08));
	const Real slip = s.shifting ? 0.85 : 1.0;
	return g.clutchCapacity * s.lockUp * s.lockUp * slip;
}

Real Powertrain::converterTorque(Real& outTurbine) const
{
	const GearboxSpec& g = spec->gearbox;
	const Real pump = std::max(1.0, s.engineSpeed), turbine = s.inputSpeed;
	if (turbine <= pump)
	{
		const Real ratio = clampReal(turbine / pump, 0.0, 1.0);
		const Real r3 = ratio * ratio * ratio;
		const Real torque = g.converterCapacity * pump * pump * (1.0 - r3 * r3);
		outTurbine = torque * std::max(1.0, g.converterStallTorqueRatio - (g.converterStallTorqueRatio - 1.0) * ratio / 0.86);
		return torque;
	}
	// The car drives the engine: the converter carries less that way round.
	const Real ratio = pump / turbine;
	const Real r3 = ratio * ratio * ratio;
	const Real torque = -0.5 * g.converterCapacity * turbine * turbine * (1.0 - r3 * r3);
	outTurbine = torque;
	return torque;
}

void Powertrain::step(const PowertrainInput& in, Real dt)
{
	const GearboxSpec& g = spec->gearbox;
	const DrivelineSpec& d = spec->driveline;
	chooseGear(in, dt);
	updateGearbox(in, dt);

	constexpr std::array<Real, kModes> kPedal{1.30, 1.0, 0.85};
	Real demand = std::pow(saturate(in.throttle), kPedal[static_cast<std::size_t>(in.mode)]);
	if (matchSpeed > 0.0) demand = saturate(0.03 * (matchSpeed - s.engineSpeed) + 0.05);
	updateEngine(in, demand, dt);

	std::array<Real, 7> inverseInertia{};
	inverseInertia[kEngine] = 1.0 / spec->engine.inertia;
	inverseInertia[kInput] = 1.0 / g.inputInertia;
	inverseInertia[kOutput] = 1.0 / g.outputInertia;
	for (int i = 0; i < kWheels; ++i) inverseInertia[static_cast<std::size_t>(kWheel0 + i)] = 1.0 / spec->axleOf(i).tyre.inertia;

	std::array<Real, 7> u{s.engineSpeed, s.inputSpeed, s.outputSpeed, s.wheelSpeed[0], s.wheelSpeed[1], s.wheelSpeed[2], s.wheelSpeed[3]};
	const std::array<Real, 7> before = u;

	const bool dry = g.device == LaunchDevice::DryClutch;
	const Real deviceCapacity = dry ? dryClutchCapacity(in, dt) : lockUpCapacity(in, dt);
	Real pump = 0.0, turbine = 0.0;
	if (!dry) pump = converterTorque(turbine);

	const Real frontHalf = 0.5 * d.frontShare, rearHalf = 0.5 * (1.0 - d.frontShare);
	const std::array<Real, kWheels> share{frontHalf, frontHalf, rearHalf, rearHalf};

	u[kEngine] += dt * (s.engineTorque - pump) * inverseInertia[kEngine];
	u[kInput] += dt * (turbine - 0.012 * s.inputSpeed) * inverseInertia[kInput];
	u[kOutput] -= dt * 0.010 * s.outputSpeed * inverseInertia[kOutput];
	const Real vectoring = d.vectoringTorque * clampReal(in.vectoring, -1.0, 1.0);
	for (int i = 0; i < kWheels; ++i)
	{
		const auto w = static_cast<std::size_t>(i);
		const auto k = static_cast<std::size_t>(kWheel0 + i);
		// Gears and joints lose a share of the torque they carry, whichever way it flows.
		const Real loss = (1.0 - g.efficiency) * std::abs(s.shaftTorque) * g.finalDrive * share[w] * clampReal(s.wheelSpeed[w], -1.0, 1.0);
		const Real vector = i == RL ? 0.5 * vectoring : (i == RR ? -0.5 * vectoring : 0.0);
		u[k] += dt * (in.tyreTorque[w] - loss + vector) * inverseInertia[k];
	}

	// Rows of the constraint system.
	const auto friction = [&](RowIndex index, Real torque) { rows[index].lo = -torque * dt; rows[index].hi = torque * dt; };
	rows[RowClutch].j = {1.0, -1.0, 0, 0, 0, 0, 0};
	friction(RowClutch, deviceCapacity);
	rows[RowGearA].j = {0, 1.0, -overallRatio(gearA) / g.finalDrive, 0, 0, 0, 0};
	friction(RowGearA, capacityA);
	rows[RowGearB].j = {0, 1.0, -overallRatio(gearB) / g.finalDrive, 0, 0, 0, 0};
	friction(RowGearB, capacityB);

	Row& shaft = rows[RowShaft];
	shaft.j = {0, 0, 1.0, -g.finalDrive * share[0], -g.finalDrive * share[1], -g.finalDrive * share[2], -g.finalDrive * share[3]};
	shaft.lo = -kLocked * dt;
	shaft.hi = kLocked * dt;
	const Real denominator = g.shaftDamping + dt * g.shaftStiffness;
	shaft.softness = 1.0 / (dt * denominator);
	shaft.bias = g.shaftStiffness * s.shaftTwist / denominator;

	const Real axleTorque = std::abs(s.shaftTorque) * g.finalDrive;
	const Real front = 0.5 / (d.frontShare > 0.0 ? 1.0 : d.couplingRatio);
	rows[RowCentre].j = {0, 0, 0, front, front, -0.5, -0.5};
	if (d.frontShare > 0.0)
	{
		// Positive impulse speeds the front up, so it moves torque from the rear to the front.
		rows[RowCentre].hi = (d.centrePreload + (d.centreFrontMax - d.frontShare) * axleTorque) * dt;
		rows[RowCentre].lo = -(d.centrePreload + (d.centreRearMax - (1.0 - d.frontShare)) * axleTorque) * dt;
	}
	else friction(RowCentre, d.couplingTorque * saturate(in.couplingShare));

	const Real rearAxle = axleTorque * (1.0 - d.frontShare);
	rows[RowRearLock].j = {0, 0, 0, 0, 0, 1.0, -1.0};
	friction(RowRearLock, 0.5 * (d.rearLockPreload + (s.shaftTorque * s.outputSpeed >= 0.0 ? d.rearLockDrive : d.rearLockCoast) * rearAxle));
	rows[RowFrontLock].j = {0, 0, 0, 1.0, -1.0, 0, 0};
	const Real frontAxle = std::abs(s.driveTorque[0] + s.driveTorque[1]);
	friction(RowFrontLock, 0.5 * (d.frontLockPreload + d.frontLockDrive * frontAxle));
	for (int i = 0; i < kWheels; ++i)
	{
		Row& r = rows[static_cast<std::size_t>(RowBrake0 + i)];
		r.j = {};
		r.j[static_cast<std::size_t>(kWheel0 + i)] = 1.0;
		const auto w = static_cast<std::size_t>(i);
		const Real torque = std::max(0.0, in.brakeTorque[w]) + std::max(0.0, in.rollingTorque[w]);
		r.lo = -torque * dt;
		r.hi = torque * dt;
	}

	const auto apply = [&](const Row& r, Real delta) { for (std::size_t k = 0; k < 7; ++k) u[k] += inverseInertia[k] * r.j[k] * delta; };
	for (Row& r : rows)
	{
		Real sum = r.softness;
		for (std::size_t k = 0; k < 7; ++k) sum += r.j[k] * r.j[k] * inverseInertia[k];
		r.inverseMass = r.hi > r.lo && sum > 1e-12 ? 1.0 / sum : 0.0;
		r.impulse = r.inverseMass > 0.0 ? clampReal(r.impulse, r.lo, r.hi) : 0.0;
		if (r.impulse != 0.0) apply(r, r.impulse);
	}
	// The impulses act as -J'λ on the speeds they hold back, written here as +J'λ with λ of the matching sign.
	for (int iteration = 0; iteration < kIterations; ++iteration)
	{
		Real change = 0.0;
		for (Row& r : rows)
		{
			if (r.inverseMass <= 0.0) continue;
			Real velocity = r.bias + r.softness * r.impulse;
			for (std::size_t k = 0; k < 7; ++k) velocity += r.j[k] * u[k];
			const Real next = clampReal(r.impulse - velocity * r.inverseMass, r.lo, r.hi);
			const Real delta = next - r.impulse;
			if (delta == 0.0) continue;
			r.impulse = next;
			change = std::max(change, std::abs(delta));
			apply(r, delta);
		}
		if (change < 1e-7) break;
	}

	s.shaftTwist = clampReal(s.shaftTwist + dt * (u[kOutput] - g.finalDrive * (share[0] * (u[3] + u[4]) + share[2] * (u[5] + u[6]))), -2.0, 2.0);
	s.shaftTorque = -shaft.impulse / dt;
	s.clutchTorque = -rows[RowClutch].impulse / dt + (dry ? 0.0 : pump);
	s.engineSpeed = std::max(0.0, u[kEngine]);
	s.inputSpeed = u[kInput];
	s.outputSpeed = u[kOutput];
	s.engineAcceleration = (u[kEngine] - before[kEngine]) / dt;
	for (int i = 0; i < kWheels; ++i)
	{
		const auto w = static_cast<std::size_t>(i);
		const auto k = static_cast<std::size_t>(kWheel0 + i);
		s.wheelAcceleration[w] = (u[k] - before[k]) / dt;
		s.wheelSpeed[w] = u[k];
		const Real held = rows[static_cast<std::size_t>(RowBrake0 + i)].impulse / dt;
		const Real total = in.brakeTorque[w] + in.rollingTorque[w];
		s.brakeApplied[w] = total > 1e-6 ? held * in.brakeTorque[w] / total : 0.0;
		Real drive = 0.0;
		for (const RowIndex index : {RowShaft, RowCentre, RowRearLock, RowFrontLock}) drive += rows[index].impulse * rows[index].j[k];
		const Real vector = i == RL ? 0.5 * vectoring : (i == RR ? -0.5 * vectoring : 0.0);
		s.driveTorque[w] = drive / dt + vector;
	}
}
} // namespace corniche
