"""Pictures of the cars, as files that Unreal opens: python -m corniche_cars.pictures

The artwork of the cockpits comes from the models and the textures of the web version; the signs of the instruments are drawn here, as distances to their outline, so that they stay sharp at any size.
Needs numpy, scipy and Pillow, not Blender.
"""
import io
import json
import math
import pathlib
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

from corniche_world import record

UNREAL = pathlib.Path(__file__).resolve().parents[2]
ASSETS = UNREAL.parent / "assets"
OUT = UNREAL / "Import/textures"
FONT = UNREAL.parent / "css/fonts/barlow-semi-condensed-latin-600-normal.woff2"

ARTWORK = {                                     # name: a file, or a model and the picture inside it
    "T_SVJ_Interior_colour": "tex/svj_interior.webp",
    "T_SVJ_Engine_colour": "tex/svj_engine.webp",
    "T_SVJ_Screen_colour": ("models/svj.glb", "Image_13"),
    "T_RS6_Screen_colour": ("models/rs6_hd.glb", "Image_1"),
}
# Cells of the signs, 8 in a row: the shader counts them in this order (Car.hlsl). A word covers four.
SIGNS = [*"0123456789RNDSP", ""] + [("km/h", 4), ("1/min x1000", 4), ("CORSA", 4), ("SPORT", 4)]
CELL, ROW, CAP, RANGE = 64, 8, 46.0, 8.0        # pixels: a cell, cells in a row, height of a capital letter, distance at which the picture is full


def _inside(model, name):
    """A picture kept inside a glTF file."""
    data = model.read_bytes()
    length = int.from_bytes(data[12:16], "little")
    head = json.loads(data[20:20 + length])
    image = next(one for one in head["images"] if one.get("name") == name)
    view, start = head["bufferViews"][image["bufferView"]], 20 + length + 8
    offset = start + view.get("byteOffset", 0)
    return Image.open(io.BytesIO(data[offset:offset + view["byteLength"]]))


def signs():
    """Distances to the outline of each sign: 0.5 on it, more inside."""
    fine = 4
    rows = -(-sum(1 if isinstance(sign, str) else sign[1] for sign in SIGNS) // ROW)
    big = Image.new("L", (ROW * CELL * fine, rows * CELL * fine), 0)
    draw, cell = ImageDraw.Draw(big), 0
    for sign in SIGNS:
        text, wide = (sign, 1) if isinstance(sign, str) else sign
        size = 1000
        font = ImageFont.truetype(str(FONT), size)
        left, top, right, bottom = font.getbbox("H")
        size *= CAP * fine / (bottom - top)
        # Long words shrink until they fit between the borders.
        while text:
            font = ImageFont.truetype(str(FONT), size)
            if font.getbbox(text)[2] - font.getbbox(text)[0] <= (wide * CELL - 2 * RANGE) * fine:
                break
            size *= 0.97
        if text:
            left, _, right, _ = font.getbbox(text)
            _, top, _, bottom = font.getbbox("H")
            x, y = (cell % ROW + wide / 2) * CELL * fine, (cell // ROW + 0.5) * CELL * fine
            draw.text((x - (left + right) / 2, y - (top + bottom) / 2), text, font=font, fill=255)
        cell += wide
    solid = np.asarray(big) > 127
    distance = (ndimage.distance_transform_edt(solid) - ndimage.distance_transform_edt(~solid)) / fine
    distance = distance.reshape(rows * CELL, fine, ROW * CELL, fine).mean((1, 3))
    return Image.fromarray(np.clip(np.round((0.5 + distance / (2 * RANGE)) * 255), 0, 255).astype(np.uint8), "L").convert("RGB")


def run(force=False):
    sources = [ASSETS / (source if isinstance(source, str) else source[0]) for source in ARTWORK.values()]
    mark = record.fingerprint([pathlib.Path(__file__)], [*sources, FONT])
    if not force and record.fresh("car pictures", mark):
        print("pictures: up to date", flush=True)
        return
    OUT.mkdir(parents=True, exist_ok=True)
    made = []
    for name, source in ARTWORK.items():
        picture = (Image.open(ASSETS / source) if isinstance(source, str) else _inside(ASSETS / source[0], source[1])).convert("RGB")
        # Smaller versions for the distance exist only for sides that are powers of two.
        size = tuple(1 << round(math.log2(side)) for side in picture.size)
        made.append(OUT / f"{name}.jpg")
        (picture if size == picture.size else picture.resize(size, Image.Resampling.LANCZOS)).save(made[-1], quality=94, subsampling=0)
    made.append(OUT / "T_CarSigns.png")
    signs().save(made[-1])
    record.keep("car pictures", made, mark)
    print(f"pictures: {len(made)} files, {sum(path.stat().st_size for path in made) / 1e6:.1f} MB", flush=True)


if __name__ == "__main__":
    run("--force" in sys.argv)
