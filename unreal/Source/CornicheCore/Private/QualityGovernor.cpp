#include "Corniche/QualityGovernor.h"

namespace corniche
{
Pacing paceFor(Real screenHertz, Real wantedFps)
{
	if (screenHertz < 1.0 || wantedFps < 1.0) return {1, std::max(wantedFps, 1.0)};
	// Screens announce 59.94 as well as 60: two per cent less than wanted is still what was wanted.
	const int refreshes = std::max(1, static_cast<int>(std::floor(1.02 * screenHertz / wantedFps)));
	return {refreshes, screenHertz / refreshes};
}

void QualityGovernor::setup(const GovernorSettings& inSettings, int startLevel)
{
	*this = QualityGovernor{};
	settings = inSettings;
	settings.levels = std::clamp(settings.levels, 1, static_cast<int>(penalty.size()));
	settings.maxLevel = std::clamp(settings.maxLevel, 0, settings.levels - 1);
	currentLevel = std::clamp(startLevel, 0, settings.maxLevel);
	currentScale = settings.maxScale;
	penaltyLength.fill(60.0);
	sinceLevel = 0.0;
}

bool QualityGovernor::update(const GovernorSample& s, Real dt)
{
	if (dt <= 0.0 || s.gpuMs <= 0.0) return false;
	for (Real& p : penalty) p = std::max(0.0, p - dt);
	sinceScale += dt;
	sinceLevel += dt;

	// Median of five frames: one hitch must not make the picture softer.
	if (filtered <= 0.0) { recent.fill(s.gpuMs); filtered = s.gpuMs; filteredCpu = s.cpuMs; }
	recent[next] = s.gpuMs;
	next = (next + 1) % recent.size();
	std::array<Real, 5> sorted = recent;
	std::nth_element(sorted.begin(), sorted.begin() + 2, sorted.end());
	const Real median = sorted[2];
	filtered += (median - filtered) * lagFactor(dt, 0.12);
	filteredCpu += (s.cpuMs - filteredCpu) * lagFactor(dt, 0.30);

	const Real budget = settings.targetMs * settings.headroom;
	const Real load = filtered / budget;
	cpuBound = filteredCpu > settings.targetMs && filteredCpu > 1.05 * filtered;

	// Resolution. GPU time follows the number of pixels only in part, so aim for less than the full correction and look again a moment later.
	const Real interval = load > 1.0 ? 0.10 : 0.30;
	if (s.scale > 0.0) currentScale = s.scale;
	else if (sinceScale >= interval)
	{
		Real wanted = currentScale;
		if (load > 1.02) wanted = currentScale * std::max(0.94, std::pow(1.0 / load, 0.65));
		else if (load < 0.93 && !cpuBound) wanted = currentScale * std::min(1.015, std::pow(0.96 / load, 0.30));
		wanted = clampReal(wanted, settings.minScale, settings.maxScale);
		if (std::abs(wanted - currentScale) > 0.0015) { currentScale = wanted; sinceScale = 0.0; }
	}

	// Levels. Only when resolution alone is not enough, or when there is clearly room to spare.
	const Real slack = s.scale > 0.0 ? 0.012 : 0.004; // the scale of the host is an average
	const bool atBottom = currentScale <= settings.minScale + slack, atTop = currentScale >= settings.maxScale - slack;
	tooSlow = atBottom && load > 1.04 ? tooSlow + dt : std::max(0.0, tooSlow - 2.0 * dt);
	const bool room = atTop && load < 0.74 && s.memoryShare < settings.memoryLow;
	tooFast = room ? tooFast + dt : 0.0;
	memoryTight = s.memoryShare > settings.memoryHigh ? memoryTight + dt : 0.0;

	const bool overloaded = tooSlow > 1.2 && sinceLevel > 1.5;
	const bool outOfMemory = memoryTight > 0.8 && sinceLevel > 2.0;
	// An overload is worth a visible change; an improvement waits for a calm moment.
	if ((overloaded || outOfMemory) && currentLevel > 0)
	{
		const auto left = static_cast<std::size_t>(currentLevel);
		// Going back down soon after going up means that this level does not hold here: wait longer before trying it again.
		if (raisedLast && sinceLevel < 45.0) penaltyLength[left] = std::min(900.0, penaltyLength[left] * 2.5);
		penalty[left] = penaltyLength[left];
		--currentLevel;
		raisedLast = false;
		sinceLevel = tooSlow = tooFast = memoryTight = 0.0;
		return true;
	}
	if (tooFast > 8.0 && sinceLevel > 15.0 && s.calm && currentLevel < settings.maxLevel && penalty[static_cast<std::size_t>(currentLevel + 1)] <= 0.0)
	{
		++currentLevel;
		raisedLast = true;
		sinceLevel = tooSlow = tooFast = 0.0;
		return true;
	}
	return false;
}
} // namespace corniche
