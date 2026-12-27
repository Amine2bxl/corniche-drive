"""Open data of IGN, the French mapping agency: relief measured by laser every 50 cm, surface with trees and roofs, aerial photographs, streets.

LiDAR HD, BD ORTHO and BD TOPO, Licence Ouverte 2.0 (Etalab): free use, with the source named. https://geoservices.ign.fr
Everything is kept in Import/cache, so that a second run does not ask the server for anything.
"""
import concurrent.futures
import hashlib
import json
import time
import urllib.error
import urllib.parse
import urllib.request

import numpy as np

from . import frame

SERVICE = "https://data.geopf.fr/wms-r/wms"
SHAPES = "https://data.geopf.fr/wfs/ows"
STREETS = "BDTOPO_V3:troncon_de_route"
GROUND = "IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93"    # bare ground
SURFACE = "IGNF_LIDAR-HD_MNS_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93"   # with trees and buildings
PHOTO = "HR.ORTHOIMAGERY.ORTHOPHOTOS"                                  # 20 cm
INFRARED = "ORTHOIMAGERY.ORTHOPHOTOS.IRC"                              # near infrared, red, green: shows what is alive
RELIEF, JPEG = "image/x-bil;bits=32", "image/jpeg"
LAMBERT, DEGREES = "EPSG:2154", "EPSG:4326"

WORKERS = 4        # a public service: no more than a browser would ask at once
NOTHING = -900.0   # below this the server says that it has no measure


def lambert(x, z):
    """East and north in Lambert-93, the grid of the survey, of a point of the map."""
    longitude, latitude = frame.degrees(x, z)
    eccentricity, power, radius = 0.08181919104281579, 0.7256077650532670, 11754255.426096
    sine = np.sin(np.radians(latitude))
    ray = radius * np.exp(-power * (np.arctanh(sine) - eccentricity * np.arctanh(eccentricity * sine)))
    angle = power * np.radians(longitude - 3.0)
    return 700000.0 + ray * np.sin(angle), 12655612.049876 - ray * np.cos(angle)


def _ask(layer, system, box, nx, nz, form):
    query = urllib.parse.urlencode({
        "SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap", "LAYERS": layer, "STYLES": "normal", "CRS": system,
        "BBOX": box, "WIDTH": nx, "HEIGHT": nz, "FORMAT": form})
    for attempt in range(5):
        try:
            request = urllib.request.Request(f"{SERVICE}?{query}", headers={"User-Agent": "terrain-pipeline/1.0"})
            with urllib.request.urlopen(request, timeout=120) as answer:
                body = answer.read()
                if answer.headers.get_content_type() == form.split(";")[0] and (form == JPEG or len(body) == nx * nz * 4):
                    return body
                problem = body[:200]
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            problem = error
        time.sleep(2.0 ** attempt)
    raise RuntimeError(f"{layer} in {box}: {problem}")


def _cached(*job):
    layer, form = job[0], job[-1]
    name = hashlib.sha256(" ".join(map(str, job)).encode()).hexdigest()[:20]
    path = frame.CACHE / "ign" / layer[:24].rstrip(".") / f"{name}.{'jpg' if form == JPEG else 'bil'}"
    if not path.exists():
        body = _ask(*job)
        path.parent.mkdir(parents=True, exist_ok=True)
        partial = path.with_suffix(".part")
        partial.write_bytes(body)
        partial.replace(path)
    return path


def streets():
    """Every street of the map: [(points of its middle [n, 2] in x and z, what the survey says of it)]."""
    (west, east), (north, south) = frame.degrees(np.array([frame.X0, frame.X1]), np.array([frame.Z0, frame.Z1]))
    wanted = "geometrie,nature,urbain,fictif,position_par_rapport_au_sol,largeur_de_chaussee,etat_de_l_objet"
    path, out = frame.CACHE / "ign/streets.json", []
    if not path.exists():
        while True:
            query = urllib.parse.urlencode({
                "SERVICE": "WFS", "VERSION": "2.0.0", "REQUEST": "GetFeature", "TYPENAMES": STREETS, "OUTPUTFORMAT": "application/json", "SRSNAME": DEGREES, "PROPERTYNAME": wanted, "SORTBY": "cleabs",
                "BBOX": f"{south:.6f},{west:.6f},{north:.6f},{east:.6f},urn:ogc:def:crs:EPSG::4326", "COUNT": 2000, "STARTINDEX": len(out)})
            with urllib.request.urlopen(urllib.request.Request(f"{SHAPES}?{query}", headers={"User-Agent": "terrain-pipeline/1.0"}), timeout=120) as answer:
                some = json.load(answer)["features"]
            out += some
            if len(some) < 2000:
                break
        path.parent.mkdir(parents=True, exist_ok=True)
        partial = path.with_suffix(".part")
        partial.write_text(json.dumps(out), encoding="utf-8")
        partial.replace(path)
    out = json.loads(path.read_text(encoding="utf-8"))
    return [(np.stack(frame.place(*np.array(one["geometry"]["coordinates"], float)[:, :2].T), 1), one["properties"]) for one in out if one["geometry"]["type"] == "LineString"]


def many(jobs):
    """Paths of many pictures, asked a few at a time, in the order of the jobs."""
    with concurrent.futures.ThreadPoolExecutor(WORKERS) as pool:
        return list(pool.map(lambda job: _cached(*job), jobs))


def picture(layer, x0, z0, nx, nz, step):
    """Aerial photograph whose pixel centres are the points x0 + i step, z0 + j step: job for many()."""
    west, north = frame.degrees(x0 - 0.5 * step, z0 - 0.5 * step)
    east, south = frame.degrees(x0 + (nx - 0.5) * step, z0 + (nz - 0.5) * step)
    return layer, DEGREES, f"{south:.10f},{west:.10f},{north:.10f},{east:.10f}", nx, nz, JPEG


def relief(layer, x0, z0, nx, nz, step, post=0.5, piece=2000):
    """Heights in metres at the points x0 + i step, z0 + j step: array [nz, nx], NaN where nothing was measured.

    The posts of the survey stand on whole multiples of 50 cm in Lambert-93. They are asked for exactly there, because the server only gives the nearest post elsewhere,
    which turns slopes into stairs; the turn from that grid to ours (3 degrees) is made here, between the four posts around each point.
    """
    corners = np.array([lambert(x, z) for x in (x0, x0 + (nx - 1) * step) for z in (z0, z0 + (nz - 1) * step)])
    west, south = np.floor(corners.min(0)) - 4
    columns, rows = (int(v) for v in np.ceil((corners.max(0) + 4 - (west, south)) / post))
    top = south + (rows - 1) * post                                           # row 0 is the northernmost
    jobs, places = [], []
    for j in range(0, rows, piece):
        for i in range(0, columns, piece):
            w, h = min(piece, columns - i), min(piece, rows - j)
            box = (west + (i - 0.5) * post, top - (j + h - 0.5) * post, west + (i + w - 0.5) * post, top - (j - 0.5) * post)
            jobs.append((layer, LAMBERT, ",".join(f"{v:.2f}" for v in box), w, h, RELIEF))
            places.append((j, i, h, w))
    posts = np.empty((rows, columns), np.float32)
    for (j, i, h, w), path in zip(places, many(jobs)):
        posts[j:j + h, i:i + w] = np.fromfile(path, "<f4").reshape(h, w)
    posts[posts < NOTHING] = np.nan

    out = np.empty((nz, nx), np.float32)
    x = x0 + np.arange(nx) * step

    def strip(first):
        z = z0 + np.arange(first, min(first + 128, nz))[:, None] * step
        east, north = lambert(x[None, :], z)
        u, v = (east - west) / post, (top - north) / post
        i, j = u.astype(np.int32), v.astype(np.int32)
        u, v = (u - i).astype(np.float32), (v - j).astype(np.float32)
        out[first:first + 128] = (posts[j, i] * (1 - u) + posts[j, i + 1] * u) * (1 - v) + (posts[j + 1, i] * (1 - u) + posts[j + 1, i + 1] * u) * v

    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        list(pool.map(strip, range(0, nz, 128)))
    return out
