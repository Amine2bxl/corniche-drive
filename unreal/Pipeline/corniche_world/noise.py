"""One picture of noise for all materials: four patterns in its four channels, seamless, as cheap for the graphics card as a single texture.

Red and green: clouds. Blue: vertical runs, for streaks and wear. Alpha: small blotches. Each channel has every value equally often, so that a threshold in a material is a share of the surface.
"""
import numpy as np
from PIL import Image

from . import frame

SIZE = 512


def _spectrum(chance, power, low, stretch=1.0):
    """Noise with energy falling as `power` of the frequency, nothing below `low` periods over the picture."""
    v, u = np.meshgrid(np.fft.fftfreq(SIZE) * SIZE, np.fft.rfftfreq(SIZE) * SIZE, indexing="ij")
    radius = np.hypot(u, v * stretch)
    weight = np.where(radius < low, 0.0, np.maximum(radius, 1.0) ** -power)
    phase = np.exp(2j * np.pi * chance.random(weight.shape))
    return np.fft.irfft2(weight * phase * chance.rayleigh(size=weight.shape), s=(SIZE, SIZE))


def _even(field):
    """The same pattern with all values from 0 to 1 equally often."""
    out = np.empty(field.size, np.float32)
    out[np.argsort(field, axis=None)] = (np.arange(field.size) + 0.5) / field.size
    return out.reshape(field.shape)


def picture():
    chance = np.random.default_rng(12)
    clouds = [_even(_spectrum(chance, 1.75, 3.0)) for _ in range(2)]
    runs = _even(_spectrum(chance, 1.6, 4.0, stretch=5.0))
    blotches = _even(_spectrum(chance, 1.15, 14.0))
    return np.clip(np.round(np.stack([*clouds, runs, blotches], -1) * 255.0), 0, 255).astype(np.uint8)


def run():
    path = frame.IMPORT / "textures/T_Noise.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(picture(), "RGBA").save(path)
    print(f"noise: {path.stat().st_size / 1e6:.1f} MB")
    return [path]
