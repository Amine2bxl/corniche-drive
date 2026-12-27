"""The road as it really is.

The web version drives on a smoothed centre line that is almost flat across. The laser survey knows better: every bump and dip, the banking of each bend, the crown of the surface.
This step measures them and writes Data/route.bin, in the format of the web version: x, y, z, width, rise to the left per metre, crown, tunnel, curvature.
The file is small and kept in the repository: the driving tests of the core run on it.
"""
import numpy as np
from scipy.linalg import solveh_banded
from scipy.ndimage import gaussian_filter1d, maximum_filter1d, minimum_filter1d

from . import frame, relief, sources

PATH = frame.UNREAL / "Data/route.bin"
HALF = 3.0                   # metres each side of the centre where the surface is measured
OFFSETS = np.arange(-HALF, HALF + 0.01, 0.5)


def frame_of(samples):
    """Unit tangent (x, z) of each sample of a closed line."""
    ahead = np.roll(samples, -1, 0) - np.roll(samples, 1, 0)
    return ahead[:, [0, 2]] / np.hypot(ahead[:, 0], ahead[:, 2])[:, None]


def right_of(tangent):
    return np.stack([-tangent[:, 1], tangent[:, 0]], 1)


def survey(samples):
    """Height of the ground across the road, [M, len(OFFSETS)]."""
    points = samples[:, None, [0, 2]] + right_of(frame_of(samples))[:, None, :] * OFFSETS[None, :, None]
    return relief.at(relief.survey(), points[..., 0], points[..., 1]).astype(np.float64)


def fit(heights):
    """Centre height, rise to the right and fall from the centre of each profile, without what stands on the road; and how far the ground is from that shape."""
    shape = np.stack([np.ones_like(OFFSETS), OFFSETS, -np.abs(OFFSETS)], 1)
    known = np.isfinite(heights)
    z = np.where(known, heights, 0.0)
    weight = known.astype(float)
    for _ in range(6):
        normal = np.einsum("ij,jk,jl->ikl", weight, shape, shape) + 1e-6 * np.eye(3)
        found = np.linalg.solve(normal, np.einsum("ij,jk,ij->ik", weight, shape, z)[..., None])[..., 0]
        away = z - found @ shape.T
        scale = 3.0 * np.median(np.abs(away), 1)[:, None] + 0.02
        weight = known / (1.0 + (away / scale) ** 2)
    rough = np.sqrt((weight * away ** 2).sum(1) / np.maximum(weight.sum(1), 1e-9))
    return found, np.where(known.all(1), rough, np.inf)


def spline(values, trust, stiffness):
    """The line that stays close to the values where they can be trusted and bends as little as possible: minimum of trust (y - value)² + stiffness (second difference)², on a closed loop."""
    pad, n = 200, len(values)
    around = np.arange(-pad, n + pad) % n
    v, w, k = values[around], trust[around], stiffness[around]
    size = len(around)
    inner = k[1:-1]
    bands = np.zeros((3, size))              # lower form: diagonal, first and second neighbour
    bands[0] = w
    bands[0, :-2] += inner
    bands[0, 1:-1] += 4.0 * inner
    bands[0, 2:] += inner
    bands[1, :-2] -= 2.0 * inner
    bands[1, 1:-1] -= 2.0 * inner
    bands[2, :-2] += inner
    return solveh_banded(bands, w * v, lower=True)[pad:pad + n]


def bend_of(height):
    """Vertical curvature of a profile sampled every two metres."""
    return (np.roll(height, -1) - 2.0 * height + np.roll(height, 1)) / 4.0


def curve_of(samples):
    """Curvature of the line seen from above, positive to the right, averaged over about 12 m."""
    tangent = frame_of(samples)
    before, after = np.roll(tangent, 3, 0), np.roll(tangent, -3, 0)
    return np.arctan2(before[:, 0] * after[:, 1] - before[:, 1] * after[:, 0], (before * after).sum(1)) / 12.0


def allowed_bend(curve):
    """How sharply the road may curve up or down at each place: under 0.45 g at the speed that the bend allows. More than that is not a bump but the bank beside a hairpin."""
    speed = np.minimum(33.0, np.sqrt(9.0 / np.maximum(np.abs(curve), 1e-6)))
    return 0.45 * 9.81 / speed ** 2


def trusted(samples, found, rough):
    """Where the survey shows the surface of our road: not under a bridge, on a viaduct that the survey took away, beside a portal, nor in a hairpin that our line cuts from one arm to the other."""
    error = found[:, 0] - samples[:, 1]
    near_tunnel = gaussian_filter1d((samples[:, 6] == 1.0).astype(float), 3.0, mode="wrap") > 0.02
    sure = (rough < 0.06) & (np.abs(error) < 0.8) & (np.abs(found[:, 1]) < 0.10) & ~near_tunnel
    # A slope that differs by more than 5 % from that of the line over 8 m means a jump to another level.
    drift = np.maximum(np.abs(np.roll(error, -2) - np.roll(error, 2)) / 8.0, np.abs(np.roll(error, -1) - np.roll(error, 1)) / 4.0)
    jump = np.where(sure, drift, 0.0) > 0.05
    sure &= ~maximum_filter1d(jump, 5, mode="wrap")
    # A few good points in the middle of doubtful ones are luck: twenty metres in a row at least.
    return maximum_filter1d(minimum_filter1d(sure.astype(int), 11, mode="wrap"), 11, mode="wrap") == 1


def refine():
    samples = sources.road()
    found, rough = fit(survey(samples))
    sure, curve = trusted(samples, found, rough), curve_of(samples)

    # How much to believe the survey. Compared lane against lane, its waves agree down to about 20 m; below, they are the noise of the laser (12 mm), not bumps.
    # A stiffness of 7 is the best filter for that noise. Shorter waves come from the roughness that the core gives to each surface.
    trust, stiffness = np.where(sure, 1.0, 0.02), np.full(len(samples), 7.0)
    # Between two measured stretches the line of the web version is followed, moved up or down to meet them.
    gap = spline(np.where(sure, found[:, 0] - samples[:, 1], 0.0), np.where(sure, 1.0, 1e-4), np.full(len(samples), 400.0))
    target, limit = np.where(sure, found[:, 0], samples[:, 1] + gap), allowed_bend(curve)
    for _ in range(60):
        height = spline(target, trust, stiffness)
        over = np.abs(bend_of(height)) > limit
        if not over.any():
            break
        stiffness *= np.where(maximum_filter1d(over, 5, mode="wrap"), 1.7, 1.0)

    # Banking: as measured, and elsewhere what the measured bends of the same tightness have on average.
    tight = np.clip(curve / 0.03, -1.0, 1.0)
    usual = -(tight[sure] @ found[sure, 1]) / (tight[sure] @ tight[sure])
    out = samples.copy()
    out[:, 1] = height
    certain = np.where(sure, 1.0, 0.0)
    out[:, 4] = -spline(np.where(sure, found[:, 1], -usual * tight), certain + 0.02, np.full(len(samples), 40.0))
    out[:, 5] = np.clip(spline(np.where(sure, found[:, 2], 0.01), certain + 0.02, np.full(len(samples), 40.0)), 0.0, 0.03)   # hollow in the middle would hold water: patches, not shape
    out[:, 7] = curve
    return out, sure, usual


def load():
    samples = np.fromfile(PATH, "<f4").reshape(-1, 8).astype(np.float64)
    if len(samples) != sources.meta()["road"]:
        raise ValueError("Data/route.bin does not belong to the road of the web version any more: run the route step again")
    return samples


def run():
    samples, sure, usual = refine()
    PATH.parent.mkdir(parents=True, exist_ok=True)
    samples.astype("<f4").tofile(PATH)
    slope = np.abs(np.roll(samples[:, 1], -1) - samples[:, 1]) / 2.0
    print(f"route: measured on {100 * sure.mean():.0f} % of its length, height moved by {np.median(np.abs(samples[:, 1] - sources.road()[:, 1])):.2f} m (median), steepest slope {100 * slope.max():.1f} %")
    print(f"route: banking up to {100 * np.abs(samples[:, 4]).max():.1f} %, {100 * usual:.1f} % in an ordinary tight bend, crown {100 * np.median(samples[:, 5]):.1f} %, vertical curvature up to {np.abs(bend_of(samples[:, 1])).max():.4f} per metre")
    return [PATH]
