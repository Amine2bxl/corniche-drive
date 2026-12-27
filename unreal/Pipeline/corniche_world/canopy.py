"""What grows: trees one by one, as the laser from above and the infrared photograph see them, and the heights of the woods further out.

Grids of one metre, [j, i] at frame.X0 + i, frame.Z0 + j, like relief.surface().
"""
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree

from . import frame, ign, layout, moorings, relief, sources

REACH = 500.0                # metres from the road: up to there every tree is a tree, further out the woods are part of the hills
CLOSE = 260.0                # up to there small ones as well
SCRUB = 70.0                 # the same for what is lower than a man
ALIVE = 0.04                 # difference of infrared and red over their sum: roofs, rocks and asphalt are below, plants above
LOW, TALL = 0.45, 32.0       # metres above the ground: below is grass, above are cranes
SIZES = ((LOW, 2.2, 1), (2.2, 5.0, 1), (5.0, 9.0, 2), (9.0, 14.0, 3), (14.0, TALL, 4))         # a tree is the highest point around it: (from, to, metres around)
SHAPE = relief.NZ // 2 + 1, relief.NX // 2 + 1

_kept = {}


def _once(function):
    def out():
        if function.__name__ not in _kept:
            _kept[function.__name__] = function()
        return _kept[function.__name__]
    out.__doc__ = function.__doc__
    return out


@_once
def built():
    """True under buildings."""
    picture = Image.new("L", (SHAPE[1], SHAPE[0]), 0)
    draw = ImageDraw.Draw(picture)
    for house in sources.buildings():
        draw.polygon([(float(x - frame.X0), float(z - frame.Z0)) for x, z in house["outline"]], fill=1, outline=1)
    return np.array(picture) > 0


@_once
def alive():
    """True where the infrared photograph sees leaves."""
    near, red = (channel.astype(np.float32) for channel in np.moveaxis(relief.mosaic(ign.INFRARED)[..., :2], -1, 0))
    return ndimage.uniform_filter((near - red) / np.maximum(near + red, 1.0), 3) > ALIVE


@_once
def heights():
    """Metres of leaves above the ground, 0 where nothing grows."""
    above = np.nan_to_num(relief.surface() - relief.ground()[::2, ::2], nan=0.0)
    grows = alive() & ~ndimage.binary_dilation(built()) & ~relief.water() & (above > LOW) & (above < TALL)
    return np.where(grows, above, 0.0).astype(np.float32)


@_once
def paved():
    """True where the ground of towns and harbours is laid by hand: flat, no lawn, houses all around or a quay. Trees may stand in it, nothing else grows there by itself."""
    ground, sea = np.asarray(relief.ground())[::2, ::2], np.asarray(relief.water())
    step = ndimage.maximum_filter(np.where(sea, -99.0, ground), 5) - ndimage.minimum_filter(np.where(sea, 99.0, ground), 5)
    flat = ~sea & (step < 0.9)
    shore = ndimage.distance_transform_edt(~sea)
    town = (ndimage.uniform_filter(built().astype(np.float32), 121) > 0.14) & ((shore > 45.0) | (ground > 3.5))      # not the beaches
    quay = np.zeros(SHAPE, bool)
    for x0, z0, x1, z1 in moorings.HARBOURS.values():
        quay[int(z0 - frame.Z0):int(z1 - frame.Z0), int(x0 - frame.X0):int(x1 - frame.X0)] = True
    quay &= (shore < 80.0) & (ground > 0.3) & (ground < 4.6)
    lawn = ndimage.binary_opening(alive() & (heights() < 1.5), iterations=2)
    out = ndimage.binary_closing(ndimage.binary_opening(flat & (town | quay) & ~lawn, iterations=2), iterations=3) & ~lawn
    return ndimage.binary_dilation(out, iterations=4, mask=out | (sea | (shore < 5.0)) & ndimage.binary_dilation(quay, iterations=5))


@_once
def from_road():
    """Metres to the centre line of the road."""
    road = layout.get()
    line = np.ones(SHAPE, bool)
    line[np.round(road.z - frame.Z0).astype(int), np.round(road.x - frame.X0).astype(int)] = False
    return ndimage.distance_transform_edt(line).astype(np.float32)


@_once
def tops():
    """One line for each plant higher than LOW: row, column, height."""
    height = heights()
    smooth = ndimage.gaussian_filter(height, 0.6)
    found = np.zeros(SHAPE, bool)
    for low, high, around in SIZES:
        y, x = np.mgrid[-around:around + 1, -around:around + 1]
        found |= (smooth == ndimage.maximum_filter(smooth, footprint=x * x + y * y <= around * around + 0.5)) & (height >= low) & (height < high)
    j, i = np.where(found)
    return j, i, height[j, i]


def crowns(j, i, height, within):
    """Radius of each crown, from the leaves that are nearer to it than to any other: the leaves of the whole map up to `within` metres of the road are shared out."""
    y, x = np.where((heights() > 0.0) & (from_road() < within))
    owner = cKDTree(np.stack([j, i], 1)).query(np.stack([y, x], 1), workers=4)[1]
    own = heights()[y, x] > 0.35 * height[owner]                                                   # what is much lower is another plant beneath
    return np.sqrt(np.maximum(np.bincount(owner[own], minlength=len(j)), 1.0) / np.pi)


@_once
def beyond():
    """Heights of the woods where no single tree is drawn, 0 closer to the road. The border goes around the crowns, not through them."""
    height, far = heights(), from_road().copy()
    j, i, _ = tops()
    y, x = np.where((height > 0.0) & (np.abs(far - REACH) < 12.0))
    far[y, x] = far[j, i][cKDTree(np.stack([j, i], 1)).query(np.stack([y, x], 1), workers=4)[1]]
    return ndimage.gaussian_filter(np.where((far >= REACH) & (height > 1.5), height, 0.0), 0.7)
