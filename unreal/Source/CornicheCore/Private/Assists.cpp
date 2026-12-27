#include "Corniche/Assists.h"

namespace corniche
{
void Assists::setup(const VehicleSpec& inSpec)
{
	spec = &inSpec;
	reset();
}

void Assists::reset()
{
	out = AssistOutput{};
	line = referenceYaw = holdPressure = understeer = 0.0;
	stabilityLimit = tractionBase = declutchClock = 1.0;
	lastWorst = worstRate = 0.0;
	request = lastSlip = slipRate = {};
	absClock = {10.0, 10.0, 10.0, 10.0};
}

void Assists::stepStability(const AssistInput& in, Real dt)
{
	const Real v = std::max(3.0, std::abs(in.speed));
	const Real gripLimit = 0.92 * in.grip * kGravity / v;
	const Real wanted = clampReal(in.speed * std::tan(in.steer) / (spec->wheelbase + 0.0024 * v * v), -gripLimit, gripLimit);
	referenceYaw += (wanted - referenceYaw) * lagFactor(dt, 0.09);

	out.stability = false;
	request = {};
	Real torque = 1.0;
	understeer = 0.0;
	const Real error = in.yawRate - referenceYaw;
	const bool active = in.stability != StabilityMode::Off && in.speed > 4.5;
	if (active)
	{
		const auto m = static_cast<std::size_t>(in.mode);
		const Real loose = in.stability == StabilityMode::Sport ? 1.8 : 1.0;
		const Real band = std::min(0.40, (0.055 + 0.9 / v) * loose);
		const Real slideLimit = spec->assists.escSideSlip[m] * loose;
		// Slide of the rear axle. The centre of mass has a side-slip of its own in every bend, 10 degrees in a hairpin, which is not a slide.
		const Real slide = std::atan2(in.lateralSpeed + spec->axles[1].x * in.yawRate, v);
		const Real slideOver = slide - clampReal(slide, -slideLimit, slideLimit);

		// Moment wanted about the vertical axis, Nm. The car turns more than asked, or slides: turn it back.
		const Real yawOver = error - clampReal(error, -band, band);
		const Real direction = signOf(std::abs(referenceYaw) > 0.03 ? referenceYaw : in.yawRate);
		const bool spinning = yawOver * direction > 0.0 || slideOver != 0.0;
		Real moment = -spec->inertia.z * 14.0 * yawOver;
		// Side-slip is positive when the car drifts to the left while pointing right: a positive moment swings the nose towards the path.
		moment += spec->inertia.z * 22.0 * slideOver;
		if (std::abs(moment) > 400.0)
		{
			out.stability = true;
			const bool left = moment > 0.0; // braking the left side turns the car to the left
			const int front = left ? FL : FR, rear = left ? RL : RR;
			const auto pressureFor = [&](int wheel, Real share) {
				const AxleSpec& axle = spec->axleOf(wheel);
				return clampReal(share * std::abs(moment) / (0.5 * axle.track) * axle.tyre.radius / axle.brakeTorque, 0.0, 0.62);
			};
			if (spinning)
			{
				request[static_cast<std::size_t>(front)] = pressureFor(front, 0.85);
				request[static_cast<std::size_t>(rear)] = pressureFor(rear, 0.15);
				torque = saturate(1.0 - 4.5 * (std::abs(yawOver) + 1.6 * std::abs(slideOver)));
			}
			else
			{
				request[static_cast<std::size_t>(rear)] = pressureFor(rear, 0.70);
				request[static_cast<std::size_t>(front)] = pressureFor(front, 0.20);
				torque = saturate(1.0 - 1.8 * std::abs(yawOver));
				understeer = std::abs(yawOver);
			}
		}
	}
	stabilityLimit = approach(stabilityLimit, torque, dt * (torque < stabilityLimit ? 9.0 : 1.6));

	// Torque vectoring follows the request of the driver first, then corrects.
	const Real turn = clampReal(0.055 * in.lateralAcceleration * (0.35 + 0.65 * in.throttle) - 2.6 * error, -1.0, 1.0);
	const Real bite = smoothStep(4.0, 12.0, in.speed) * saturate(0.15 + in.throttle);
	out.vectoring += (-turn * bite - out.vectoring) * lagFactor(dt, 0.045);
}

void Assists::stepTraction(const AssistInput& in, Real dt)
{
	const auto m = static_cast<std::size_t>(in.mode);
	const bool active = in.launch || in.stability != StabilityMode::Off;
	const Real loose = in.stability == StabilityMode::Sport ? 1.5 : 1.0;
	const Real target = in.launch ? spec->assists.launchSlip : spec->assists.tcsSlip[m] * loose;
	// Slip measured against at least a walking pace, or it would have no meaning at a standstill.
	const Real base = std::max(2.4, std::abs(in.speed));
	std::array<Real, kWheels> slip{};
	for (std::size_t i = 0; i < slip.size(); ++i) slip[i] = (in.rollingSpeed[i] - in.hubSpeed[i]) / base * (in.gear < 0 ? -1.0 : 1.0);
	const Real front = 0.5 * (slip[FL] + slip[FR]), rear = 0.5 * (slip[RL] + slip[RR]);
	const Real worst = std::max(std::max(front, rear), 0.75 * std::max(std::max(slip[FL], slip[FR]), std::max(slip[RL], slip[RR])));

	worstRate += ((worst - lastWorst) / dt - worstRate) * lagFactor(dt, 0.006);
	lastWorst = worst;
	out.traction = false;
	Real tractionLimit = 1.0;
	if (active && in.throttle > 0.02)
	{
		// The slow part learns the torque the road takes, the fast part catches the slip itself.
		const Real over = worst - target;
		if (over > 0.0) tractionBase -= dt * (1.2 + 13.0 * std::min(over, 0.4));
		else tractionBase += dt * clampReal(-34.0 * over, 0.5, 4.5);
		tractionBase = clampReal(tractionBase, 0.12, 1.0);
		tractionLimit = clampReal(tractionBase - 3.4 * std::max(0.0, over + 0.012 * worstRate), 0.05, 1.0);
		out.traction = over > 0.0 && tractionLimit < 0.97;

		// A single spinning wheel is held by its brake, which sends the torque to the other side.
		for (const int left : {FL, RL})
		{
			const auto a = static_cast<std::size_t>(left), b = a + 1;
			const Real difference = slip[a] - slip[b];
			const std::size_t spinning = difference > 0.0 ? a : b;
			const Real excess = std::abs(difference) - 0.10 * loose;
			if (excess > 0.0 && slip[spinning] > target && in.speed < 28.0) request[spinning] = std::max(request[spinning], std::min(0.30, 0.9 * excess));
		}
	}
	else tractionBase = approach(tractionBase, 1.0, 4.0 * dt);

	// Hard braking, or an engine that drags the driven wheels on a slippery road: the drive opens.
	const bool dragging = in.throttle < 0.02 && std::min(front, rear) < -0.10 && in.speed > 3.0;
	const bool braking = in.brake > 0.05 && (out.abs[RL] || out.abs[RR] || out.abs[FL] || out.abs[FR]);
	declutchClock = dragging || braking ? 0.0 : declutchClock + dt;
	out.declutch = declutchClock < 0.20 && in.throttle < 0.05;
	out.torqueLimit = std::min(tractionLimit, stabilityLimit);

	// Front coupling (rear-biased cars): closes with the throttle and with rear slip, opens in tight bends and under braking.
	const Real demand = 0.22 + 0.38 * in.throttle + 7.0 * std::max(0.0, rear - front - 0.01) - 0.5 * smoothStep(0.15, 0.5, std::abs(in.steer)) * (1.0 - in.throttle) + 1.2 * std::min(0.3, std::max(0.0, stabilityLimit < 0.95 ? 0.2 : 0.0));
	const Real wanted = in.brake > 0.1 || in.handbrake > 0.2 ? 0.0 : saturate(demand);
	out.couplingShare += (wanted - out.couplingShare) * lagFactor(dt, 0.055);
}

void Assists::stepBrakes(const AssistInput& in, Real dt)
{
	// Vacuum booster and pipes: the pressure follows the pedal in a few hundredths of a second.
	const Real pedal = std::pow(saturate(in.brake), 1.25);
	line += (pedal - line) * lagFactor(dt, pedal > line ? 0.045 : 0.030);

	// The car holds itself once the driver has brought it to rest, until the throttle is used.
	if (std::abs(in.speed) < 0.12 && in.brake > 0.05) holdPressure = std::max(holdPressure, 0.30);
	if (in.throttle > 0.03 && in.brake < 0.05) holdPressure = approach(holdPressure, 0.0, 1.6 * dt);

	const Real total = in.load[0] + in.load[1] + in.load[2] + in.load[3];
	const Real rearShare = total > 100.0 ? (in.load[RL] + in.load[RR]) / total : 0.5;
	for (int i = 0; i < kWheels; ++i)
	{
		const auto w = static_cast<std::size_t>(i);
		const AxleSpec& axle = spec->axleOf(i);
		Real wanted = std::max(line, holdPressure);
		if (!isFront(i))
		{
			// Electronic brake distribution: the rear never gets more than its share of the load.
			const Real frontTorque = line * spec->axles[0].brakeTorque / spec->axles[0].tyre.radius;
			const Real fair = frontTorque * rearShare / std::max(0.2, 1.0 - rearShare) * axle.tyre.radius / axle.brakeTorque;
			wanted = std::max(std::min(line, 0.96 * fair), holdPressure);
		}
		// Brakes drag nothing while the stability control works on a wheel the driver is not braking.
		wanted = std::max(wanted, request[w]);

		const Real v = std::abs(in.hubSpeed[w]);
		const Real slip = v > 0.5 ? clampReal(1.0 - in.rollingSpeed[w] * signOf(in.hubSpeed[w]) / v, -1.0, 1.0) : 0.0;
		slipRate[w] += ((slip - lastSlip[w]) / dt - slipRate[w]) * lagFactor(dt, 0.004);
		lastSlip[w] = slip;
		absClock[w] += dt;

		Real& p = out.pressure[w];
		const Real threshold = spec->assists.absSlip + 0.35 / std::max(3.0, v);
		const Real leading = slip + 0.010 * slipRate[w];
		if (v > 1.8 && wanted > 0.02 && leading > threshold)
		{
			if (leading > 1.22 * threshold || slip > 1.35 * threshold) p = std::max(0.0, p - dt * (9.0 + 70.0 * std::min(0.3, leading - threshold)));
			absClock[w] = 0.0;
		}
		else
		{
			// Quick build at first, then small steps for as long as the wheel is close to its limit.
			const Real rate = absClock[w] < 0.45 ? 2.2 + 26.0 * std::max(0.0, threshold - leading) : 22.0;
			p = approach(p, wanted, dt * (wanted > p ? rate : 30.0));
		}
		out.abs[w] = absClock[w] < 0.25 && in.brake > 0.05 && v > 1.8;
	}
	// Select-low at the rear keeps the car straight when one side has less grip.
	if (in.brake > 0.05 && in.speed > 3.0 && (out.abs[RL] || out.abs[RR]))
	{
		const Real low = std::min(out.pressure[RL], out.pressure[RR]);
		for (const std::size_t w : {std::size_t{RL}, std::size_t{RR}})
			if (request[w] <= 0.0) out.pressure[w] = std::min(out.pressure[w], low + 0.03);
	}
}

const AssistOutput& Assists::step(const AssistInput& input, Real dt)
{
	stepStability(input, dt);
	stepTraction(input, dt);
	stepBrakes(input, dt);
	return out;
}
} // namespace corniche
