"""What the parts of the source models are called, and which material and which colour they get in Unreal.

Models of the web version: metres, z forward, y up, x to the left; parts are named `group|material`.
Meshes made here: the axes of the world pipeline, seen from the car. x forward, y up, z to the right; Unreal then reads x forward, y to the right, z up.
"""
import dataclasses
import json
import pathlib

import numpy as np

UNREAL = pathlib.Path(__file__).resolve().parents[2]
MODELS = UNREAL.parent / "assets/models"
PATH = UNREAL / "Data/cars.json"

# Parts of the body and the slot that they fill. Bodywork that other makers sell (kit_*) stays in the web version.
OUTSIDE = {
    "body": {"paint": "CarPaint", "accent": "CarTrim", "carbon": "CarTrim", "gloss": "CarGloss", "wintrim": "CarGloss", "grille": "CarGrille", "chrome": "CarBadge", "badge": "CarBadge", "crest": "CarCrest", "badge_red": "CarRed",
             "mirrorcap": "CarCap", "mirror": "CarMirror", "plastic": "CarMatte", "dark": "CarMatte", "reflector": "CarReflector", "lens": "CarProjector",
             "light_front": "CarLampFront", "light_fog": "CarLampFog", "light_rear": "CarLampRear", "light_brake": "CarLampBrake", "light_ind": "CarLampTurn", "light_rev": "CarLampReverse",
             "flag_g": "CarFlagGreen", "flag_w": "CarFlagWhite", "flag_r": "CarFlagRed"},
    "hood": {"paint": "CarPaint"}, "spoiler": {"paint": "CarPaint"}, "roof": {"paint": "CarRoof"}, "ehood": {"paint": "CarPaint", "carbon": "CarTrim"}, "wing": {"carbon": "CarTrim"}, "rails": {"rails": "CarGloss"},
    "exh_stock": {"exhaust": "CarExhaust"},
}
INSIDE = {
    "int": {"leather": "CarDash", "leather2": "CarDash", "headliner": "CarHeadliner", "belt": "CarBelt", "carpet": "CarCarpet", "plastic": "CarPlastic", "gloss": "CarPiano", "chrome": "CarSatin", "metal": "CarInlay", "trim": "CarInlay",
            "mesh": "CarGrille", "mirror": "CarMirror", "screen": "CarScreen", "engine": "CarEngine", "print": "CarPrint", "printr": "CarPrintRed", "amb": "CarAmbient", "metalp": "CarPedal", "stitch": "CarStitch", "perf": "CarSpeaker"},
    "seats": {"leather": "CarSeat", "metal": "CarInlay"},
    "roofpanel": {"paint": "CarRoof", "leather": "CarHeadliner", "metal": "CarSatin", "gloss": "CarPiano"},
}
STEERING = {"leather": "CarRimLeather", "wheel": "CarRimLeather", "crest": "CarCrest", "badge": "CarBadge", "chrome": "CarSatin", "gloss": "CarPiano", "plastic": "CarPlastic", "print": "CarPrint", "printr": "CarPrintRed", "screen": "CarScreen"}
PANES = {"glassF": "CarWindscreen", "glassS": "CarWindow", "glassR": "CarWindow", "glassE": "CarWindow"}
COVERS = {"glass_light": "CarLens", "glass_red": "CarLensRed"}
# Lamps shine when the game says so. The number goes into the coordinates of their points, where other parts keep how much of a metal they are: see Shaders/CarPart.hlsl.
FRONT, TURN, REAR, BRAKE, REVERSE, FOG, HEAT, CABIN = range(2, 10)
# Material in Unreal, colour, roughness, metal or lamp. The materials of a car are few and large; what makes small parts differ lies in their points. {car} stands for the name of the car.
PALETTE = {
    "CarPaint": ("{car}_Paint", 0xffffff, 0.4, 0), "CarRoof": ("{car}_Paint", 0xffffff, 0.4, 0),
    "CarTrim": ("{car}_Carbon", 0x1a1a1c, 0.3, 0), "CarInlay": ("{car}_Carbon", 0x1a1a1c, 0.3, 0),
    "CarGloss": ("Car_Lacquer", 0x070708, 0.16, 0), "CarPiano": ("Car_Lacquer", 0x060607, 0.10, 0), "CarCap": ("Car_Lacquer", 0x070708, 0.16, 0),
    "CarRim": ("Car_Lacquer", 0x0a0a0b, 0.24, 0.4), "CarRimAccent": ("Car_Lacquer", 0x0a0a0b, 0.24, 0.4), "CarRimCap": ("Car_Lacquer", 0x0a0a0b, 0.3, 0),
    "CarCaliper": ("Car_Lacquer", 0xa80a0e, 0.30, 0),
    "CarGrille": ("Car_Part", 0x08080a, 0.30, 0.3), "CarBadge": ("Car_Part", 0x0b0b0c, 0.20, 0.4), "CarCrest": ("Car_Part", 0xd0a24a, 0.24, 1), "CarRed": ("Car_Part", 0xc01018, 0.30, 0), "CarMatte": ("Car_Part", 0x161617, 0.62, 0),
    "CarMirror": ("Car_Part", 0xdfe3e6, 0.02, 1), "CarReflector": ("Car_Part", 0x5a0508, 0.15, 0), "CarProjector": ("Car_Part", 0xb8c0c8, 0.06, 1), "CarExhaust": ("Car_Part", 0x0b0b0c, 0.25, 0.6),
    "CarSatin": ("Car_Part", 0x8c9094, 0.28, 1), "CarPedal": ("Car_Part", 0xa4a8ac, 0.38, 1), "CarSpeaker": ("Car_Part", 0x8d9195, 0.35, 1), "CarPaddle": ("Car_Part", 0x0d0d0e, 0.34, 0.5), "CarStitch": ("Car_Part", 0x8c0f14, 0.75, 0),
    "CarPlate": ("Car_Part", 0xe4e2da, 0.35, 0), "CarPlateText": ("Car_Part", 0x101013, 0.40, 0), "CarFlagGreen": ("Car_Part", 0x0b7a3b, 0.4, 0), "CarFlagWhite": ("Car_Part", 0xe0ded8, 0.4, 0), "CarFlagRed": ("Car_Part", 0xb8141c, 0.4, 0),
    "CarHat": ("Car_Part", 0x1a1a1c, 0.5, 0.5), "CarBarrel": ("Car_Part", 0x0c0c0d, 0.35, 0.6), "CarBolt": ("Car_Part", 0x9a9da1, 0.28, 1), "CarCaliperMetal": ("Car_Part", 0x8a8c90, 0.35, 1),
    "CarLampFront": ("Car_Part", 0xe8f1ff, 0.12, FRONT), "CarLampFog": ("Car_Part", 0xe8f1ff, 0.12, FOG), "CarLampRear": ("Car_Part", 0xff1206, 0.15, REAR), "CarLampBrake": ("Car_Part", 0xff1a08, 0.15, BRAKE),
    "CarLampTurn": ("Car_Part", 0xff7a08, 0.15, TURN), "CarLampReverse": ("Car_Part", 0xf4f6ff, 0.15, REVERSE), "CarDisc": ("Car_Part", 0x4a4b4e, 0.42, HEAT),
    "CarPrint": ("Car_Part", 0xe6e6e6, 0.5, CABIN), "CarPrintRed": ("Car_Part", 0xff2a1a, 0.5, CABIN), "CarAmbient": ("Car_Part", 0xff2010, 0.4, CABIN),
    "CarDash": ("Car_Leather", 0x29292b, 0.55, 0), "CarRimLeather": ("Car_Leather", 0x1c1c1e, 0.45, 0), "CarPlastic": ("Car_Plastic", 0x1f1f21, 0.55, 0), "CarSeat": ("{car}_Seat", 0x29292b, 0.55, 0),
    "CarHeadliner": ("Car_Fabric", 0x3c3c40, 0.9, 0), "CarBelt": ("Car_Fabric", 0x1c1c1e, 0.7, 0), "CarCarpet": ("Car_Fabric", 0x1b1b1d, 0.95, 0),
    "CarScreen": ("{car}_Screen", 0xffffff, 0.12, 0), "CarEngine": ("{car}_Engine", 0xffffff, 0.45, 0),
    "CarTyre": ("Car_Rubber", 0x1c1c1d, 0.82, 0), "CarTyreMark": ("Car_Rubber", 0x262627, 0.70, 0), "CarTyreBrand": ("Car_Rubber", 0x2e2e30, 0.65, 0),
    "CarWindscreen": ("Car_Glass", 0xdfe9e6, 0.0, 0), "CarWindow": ("Car_Glass", 0x767c7b, 0.0, 0), "CarLens": ("Car_Glass", 0xf6f8f8, 0.0, 0), "CarLensRed": ("Car_Glass", 0xd8140c, 0.0, 0),
}
CHOICES = {
    "RS6": {"CarPlateText": ("Car_Part", 0x12389a, 0.40, 0), "CarPaddle": ("Car_Part", 0x8c9094, 0.30, 1)},
    "SVJ": {"CarCaliper": ("Car_Lacquer", 0x3fa312, 0.30, 0), "CarCap": ("SVJ_Carbon", 0x1a1a1c, 0.3, 0), "CarExhaust": ("Car_Part", 0x9a8c82, 0.22, 1), "CarWindow": ("Car_Glass", 0xaeb6b4, 0.0, 0),
            "CarDash": ("SVJ_Interior", 0xffffff, 0.55, 0), "CarRimLeather": ("SVJ_Interior", 0xffffff, 0.45, 0), "CarHeadliner": ("Car_Fabric", 0x29292b, 0.9, 0), "CarBelt": ("Car_Fabric", 0x3f9a18, 0.7, 0),
            "CarTyreBrand": ("Car_Rubber", 0xd2d0ca, 0.60, 0)},
}


def dress(car, slot):
    """Material, colour as three bytes, roughness, and metal or lamp of a part."""
    material, colour, rough, metal = CHOICES[car].get(slot, PALETTE[slot])
    return material.format(car=car), (colour >> 16, colour >> 8 & 255, colour & 255), rough, metal


RIM = {"main": "CarRim", "accent": "CarRimAccent", "cap": "CarRimCap", "bolt": "CarBolt", "logo": "CarBolt"}
CALIPER = {"caliper": "CarCaliper", "calmetal": "CarCaliperMetal"}


@dataclasses.dataclass(frozen=True)
class Axle:
    source: tuple        # outer face of the left wheel in the source model
    track: float
    hub: float           # height of the wheel centre when the car stands on its springs
    lower: float         # by how much the body sits lower there than in the source model
    tyre: tuple          # width in millimetres, height in per cent of it, rim in inches

    @property
    def width(self): return self.tyre[0] / 1000

    @property
    def rim(self): return self.tyre[2] * 0.0254 / 2

    @property
    def radius(self): return self.rim + self.width * self.tyre[1] / 100


@dataclasses.dataclass(frozen=True)
class Car:
    name: str
    files: tuple
    scale: float         # true size over that of the source model
    length: float
    width: float         # without the mirrors
    height: float
    wheelbase: float
    axles: tuple
    rim: str
    disc: tuple          # distance from the middle of the car, radius
    steering: dict
    eye: tuple
    gaze: tuple
    bonnet: tuple
    exhausts: tuple
    plate: str

    def seated(self, points):
        """Places of the source model in the axes made here, from the point of the road between the axles.

        The model is first brought to its true size. The axles then move to the true wheelbase, by 2 mm at most: the car is stretched between the arches and pressed together behind them, the arches and the length keep their shape and their size.
        It also comes down on its springs, as far as the known distance from the hubs to the arches and the known height of the car ask for.
        """
        points = np.asarray(points, float) * self.scale
        front, rear = self.axles
        middle, half = self.scale * (front.source[2] + rear.source[2]) / 2, self.scale * (front.source[2] - rear.source[2]) / 2
        along, by, arch, end = points[..., 2] - middle, self.wheelbase / 2 - half, 0.44, self.length / 2
        forward = along + np.interp(along, [-end, -half - arch, -half + arch, half - arch, half + arch, end], [0.0, -by, -by, by, by, 0.0])
        lower = rear.lower + (forward / self.wheelbase + 0.5) * (front.lower - rear.lower)
        return np.stack([forward, points[..., 1] - lower, -points[..., 0]], -1)


def turned(directions):
    """Directions of the source model in the axes made here."""
    directions = np.asarray(directions, float)
    return np.stack([directions[..., 2], directions[..., 1], -directions[..., 0]], -1)


def cars():
    data = json.loads(PATH.read_text(encoding="utf-8"))["cars"]
    fixed = lambda value: tuple(map(fixed, value)) if isinstance(value, list) else value
    out = {}
    for name, one in data.items():
        one = {key: fixed(value) if key != "axles" else tuple(Axle(**{k: fixed(v) for k, v in axle.items()}) for axle in value) for key, value in one.items()}
        out[name] = Car(name=name, **one)
    return out
