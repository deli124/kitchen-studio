#!/usr/bin/env python3
"""Downloads the CC0 furniture and textures Kitchen Studio ships, from Poly Haven and ambientCG.

Everything on polyhaven.com is CC0 (public domain): https://polyhaven.com/license
Everything on ambientcg.com is CC0 too: https://docs.ambientcg.com/license/
Needs Pillow and numpy, and Node for gltf-transform (MIT). Re-running skips what is already there.

    python3 scripts/fetch-cc0-assets.py                    everything
    python3 scripts/fetch-cc0-assets.py --materials-only   textures and their tables, leaves the furniture alone
"""
from __future__ import annotations

import io
import json
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ITEMS = ROOT / "apps/editor/public/items/cc0"
TEXTURES = ROOT / "apps/editor/public/material/cc0"
API = "https://api.polyhaven.com"
ACG = "https://ambientcg.com"
# ambientCG's download link answers with a redirect to its file host.
HOSTS = (
    "https://dl.polyhaven.org/", "https://cdn.polyhaven.com/", f"{API}/",
    f"{ACG}/", "https://acg-download.struffelproductions.com/",
)
GLTF_TRANSFORM = "@gltf-transform/cli@4.2.1"

# material id in the editor -> (Poly Haven texture, label)
# `#rrggbb` recolours the picture around that tone (some veneers on Poly Haven are dyed); `turn` makes
# the grain run upwards, as it does on a door.
MATERIALS = {
    "wood-finewood27": ("oak_veneer_01", "Oak", None, False),
    "wood-woodfine1": ("ash_veneer", "Ash", "#d3bd98", True),
    "wood-woodfine2": ("ash_veneer", "Maple", "#e3d2b4", True),
    "wood-woodfine22": ("grey_oak_veneer_01", "Grey oak", "#a69b8d", True),
    "wood-woodplank19": ("mocha_oak_veneer", "Mocha oak", "#866a52", True),
    "wood-squareparquet21": ("black_oak_veneer", "Black oak", "#3a3632", True),
    "wood-squareparquet23": ("natural_walnut_veneer", "Walnut", "#7b5437", True),
    "wood-woodenparquet11": ("american_walnut_veneer", "American walnut", "#573a28", True),
    "wood-woodfine24": ("cherry_veneer", "Cherry", "#a5653d", True),
    "wood-woodfine13": ("bamboo_veneer", "Bamboo", None, True),
    "wood-woodfine11": ("laminate_floor", "Butcher block", "#b78a57", False),
    "wood-floorplank1": ("laminate_floor_02", "Laminate, light", None, False),
    "wood-woodparquet14": ("laminate_floor_03", "Laminate, warm", None, False),
    "wood-woodparquet121": ("laminate_floor", "Strip parquet", None, False),
    "wood-woodplank48": ("wood_floor", "Wood floor", None, False),
    "wood-hungarianparquet10": ("herringbone_parquet", "Herringbone", None, False),
    "wood-hungarianparquet2": ("diagonal_parquet", "Diagonal parquet", "#8a5a36", False),
    "flooring-tiles3": ("long_white_tiles", "Metro tile", None, False),
    "flooring-tiles4": ("square_tiles", "Mosaic tile", "#d3cec3", False),
    "flooring-ceramic53": ("interior_tiles", "Interior tile", None, False),
    "flooring-tile85a": ("large_floor_tiles_02", "Large tile", "#8f9091", False),
    "flooring-tile86": ("terracotta_floor_tiles", "Terracotta tile", "#8f4a30", False),
    "flooring-tile20": ("marble_mosaic_tiles", "Marble mosaic", "#b9b2a8", False),
    "flooring-wallstone1": ("stone_tile_wall", "Stone wall", None, False),
    "concrete-raw": ("brushed_concrete", "Concrete", "#a7a39c", False),
    "concrete-polished": ("concrete_floor_02", "Concrete floor", "#9b978f", False),
    "concrete-plaster": ("painted_plaster_wall", "Painted plaster", "#e2ddd4", False),
    "concrete-stucco": ("white_stucco", "White stucco", None, False),
    "concrete-drywall": ("grey_plaster", "Plaster", "#d8d4cc", False),
}

PH, AC = "polyhaven", "ambientcg"
# Kitchen Studio's own ids (packages/core/src/kitchen-materials.ts): id -> (site, asset, label, metres
# per tile, extra). Metres None takes the site's own measurement; ambientCG leaves many unmeasured,
# and those are sized here from the picture (planks ~ 150-200 mm wide, a subway tile 75 x 150 mm…).
EXTRA: dict[str, tuple] = {
    # Wood floors
    "ks-plank-oak-wide": (PH, "oak_wood_planks", "Wide oak plank", None),
    "ks-plank-honey": (PH, "wooden_floor_01", "Honey oak plank", None),
    "ks-parquet-strip": (PH, "rectangular_parquet", "Strip parquet", None),
    "ks-plank-light-oak": (AC, "WoodFloor051", "Light oak plank", None),
    "ks-plank-pine": (AC, "WoodFloor040", "Pine plank", None),
    # About 22 strips of ~7 cm across the picture.
    "ks-plank-maple": (AC, "WoodFloor062", "Maple strip plank", 1.5),
    # About 14 planks of ~12 cm.
    "ks-plank-espresso": (AC, "WoodFloor064", "Espresso plank", 1.6),
    "ks-herringbone-pine": (AC, "WoodFloor034", "Herringbone, pine", None),
    "ks-herringbone-light": (AC, "WoodFloor036", "Herringbone, light", None),
    "ks-herringbone-diagonal": (AC, "WoodFloor058", "Herringbone, diagonal", None),
    # Thin strips laid diagonally, ~6 cm wide.
    "ks-herringbone-dark": (AC, "WoodFloor016", "Herringbone, dark", 1.2),
    "ks-chevron-oak": (AC, "WoodFloor057", "Chevron parquet", None),
    "ks-parquet-basket": (AC, "WoodFloor054", "Basket-weave parquet", None),
    "ks-parquet-versailles": (AC, "WoodFloor055", "Versailles parquet", None),
    # Nine blocks of ~13 cm across.
    "ks-parquet-mosaic-dark": (AC, "WoodFloor070", "Mosaic parquet, dark", 1.2),
    # Tiles
    "ks-tile-stone-checker": (PH, "floor_tiles_06", "Stone checker tile", None),
    "ks-tile-beige-300": (PH, "floor_tiles_08", "Beige tile 300", None),
    "ks-tile-granite-600": (PH, "granite_tile_03", "Granite tile 600", None),
    "ks-tile-terracotta-dots": (PH, "patterned_terracotta_tiling", "Terracotta with insets", None),
    "ks-tile-white-square": (AC, "Tiles107", "White square tile", None),
    "ks-tile-black-square": (AC, "Tiles108", "Black square tile", None),
    "ks-tile-hex-white": (AC, "Tiles071", "White hexagon mosaic", None),
    "ks-tile-hex-black": (AC, "Tiles072", "Black hexagon mosaic", None),
    # Fourteen rounds of ~22 mm across.
    "ks-tile-penny-black": (AC, "Tiles129B", "Black penny mosaic", 0.32),
    "ks-tile-limestone": (AC, "Tiles139", "Limestone tile", None),
    "ks-tile-limestone-long": (AC, "Tiles143", "Limestone tile, long", None),
    "ks-tile-marble-checker": (AC, "Tiles074", "Marble checker, black and beige", None),
    # Four tiles of 300 mm across.
    "ks-tile-checker-bw": (AC, "Tiles012", "Marble checker, black and white", 1.2),
    "ks-tile-terrazzo-beige": (AC, "Tiles109", "Terrazzo tile, beige", None),
    # 100 x 300 mm: thirteen rows and four and a half tiles across.
    "ks-tile-subway-green": (AC, "Tiles032", "Green subway tile", 1.3),
    "ks-terrazzo-beige": (AC, "Terrazzo019L", "Terrazzo, beige", None),
    # Chips up to ~3 cm.
    "ks-terrazzo-white": (AC, "Terrazzo013", "Terrazzo, white", 0.8),
    "ks-terrazzo-colour": (AC, "Terrazzo009", "Terrazzo, coloured", 0.8),
    # Stone
    "ks-limestone-sand": (PH, "marble_01", "Limestone, sand", None),
    "ks-slate-dark": (PH, "granite_tile", "Dark slate tile", None),
    # Slabs, unmeasured: veins sized to read as a slab, not as mosaic.
    "ks-marble-grey-veined": (AC, "Marble012", "Veined grey marble", 1.2),
    "ks-marble-white-polished": (AC, "Marble021", "Polished white marble", 1.2),
    "ks-marble-black-polished": (AC, "Marble016", "Nero marble", 1.0),
    "ks-marble-crema": (AC, "Marble014", "Crema marble", 1.2),
    "ks-marble-carrara": (AC, "Marble019", "White marble, fine veins", 1.2),
    "ks-travertine": (AC, "Travertine009", "Travertine", None),
    "ks-travertine-earth": (AC, "Travertine001", "Travertine, earth", None),
    "ks-onyx-white": (AC, "Onyx015", "White onyx", 1.2),
    # Walls
    "ks-wall-beige-plaster": (PH, "beige_wall_001", "Beige plaster", None),
    "ks-microcement-grey": (PH, "plastered_wall_04", "Microcement, grey", None),
    "ks-microcement-sand": (AC, "Concrete048", "Microcement, sand", 2.0),
    "ks-wall-plaster-white": (AC, "Plaster001", "White plaster", 2.0),
    "ks-wall-plaster-textured": (AC, "Plaster003", "Textured plaster", 1.5),
    "ks-wallpaper-woodchip": (AC, "Wallpaper001A", "Woodchip wallpaper", 0.5),
    "ks-wall-linen-blue": (PH, "rough_linen", "Linen, blue", None),
    "ks-wall-linen-grey": (AC, "Fabric036", "Linen, grey", 0.3),
    "ks-wall-weave-grey": (AC, "Fabric082A", "Fine weave, grey", 0.3),
    "ks-wall-hessian": (PH, "hessian_230", "Hessian", None),
    "ks-wall-beadboard": (PH, "white_planks_clean", "Beadboard panelling", None),
    "ks-wall-whitewashed-brick": (PH, "whitewashed_brick", "Whitewashed brick", None),
    # Worktops
    "ks-worktop-smoked-oak": (PH, "kitchen_wood", "Smoked oak worktop", None),
    "ks-worktop-wenge": (PH, "wood_table_001", "Wenge worktop", None),
    "ks-worktop-oak": (AC, "Wood049", "Oak worktop", None),
    "ks-worktop-espresso": (AC, "Wood051", "Espresso worktop", None),
    "ks-worktop-birch-block": (AC, "Wood090A", "Birch block worktop", None),
    "ks-worktop-pine": (AC, "Wood096", "Pine worktop", None),
    "ks-worktop-steel": (AC, "Metal009", "Brushed stainless steel", 1.0, {"metalness": 1}),
    # Grains of 5-8 mm.
    "ks-worktop-granite-grey": (AC, "Granite002A", "Grey granite", 0.6),
    "ks-worktop-granite-brown": (AC, "Granite004B", "Brown granite", 0.6),
}

# Drawn by this script, so there is nothing to credit: material id -> (name, label, metres per tile)
STONES = {
    "flooring-statuarettowhite": ("marble_white", "White marble", 1.4),
    "flooring-darkceramic22": ("marble_black", "Black marble", 1.4),
    "flooring-greenquartzitea": ("quartz_white", "White quartz", 0.8),
    "flooring-lightceramic24": ("quartz_grey", "Grey quartz", 0.8),
    "flooring-tile79": ("granite_light", "Light granite", 0.7),
    "flooring-greenlabradorite": ("granite_dark", "Dark granite", 0.7),
    "flooring-terrazzo19": ("terrazzo", "Terrazzo", 0.9),
}

F, K, A, O = "furniture", "kitchen", "appliance", "outdoor"
W, C = "wall-side", "ceiling"
# Poly Haven model -> (catalog category, attachment)
MODELS: dict[str, tuple[str, str | None]] = {
    **{m: (F, None) for m in """dining_table WoodenTable_01 round_wooden_table_01 round_wooden_table_02 small_wooden_table_01
    dining_chair_02 painted_wooden_chair_01 WoodenChair_01 modern_arm_chair_01 mid_century_lounge_chair bar_chair_round_01
    metal_stool_01 wooden_stool_01 folding_wooden_stool plastic_monobloc_chair_01 Ottoman_01 sofa_02 sofa_03 Sofa_01
    CoffeeTable_01 modern_coffee_table_01 coffee_table_round_01 side_table_01 ClassicConsole_01 drawer_cabinet
    modern_wooden_cabinet wooden_display_shelves_01 GreenChair_01 ceramic_vase_01 ceramic_vase_02
    ceramic_vase_03 brass_vase_01 potted_plant_02 potted_plant_04 calathea_orbifolia_01 fern_02
    mantel_clock_01 throw_pillows_01 standing_picture_frame_01""".split()},
    **{m: (F, W) for m in "hanging_picture_frame_01 fancy_picture_frame_01 wall_clock ornate_mirror_01".split()},
    **{m: (K, None) for m in """wooden_cutting_board brass_pan_01 brass_pot_01 pot_enamel_01 jug_01 metal_jug ceramic_pot
    wooden_bowl_01 wooden_bowl_02 vintage_electric_kettle wicker_basket_01 food_apple_01 lemon food_pears_asian_01
    carrot_cake croissant food_avocado_01 yellow_onion bananas""".split()},
    **{m: (A, None) for m in "Television_01 television_02 vintage_microwave electric_stove desk_lamp_arm_01".split()},
    **{m: (A, C) for m in "modern_ceiling_lamp_01 hanging_industrial_lamp caged_hanging_light lantern_chandelier_01 ceiling_fan".split()},
    **{m: (A, W) for m in "industrial_wall_lamp".split()},
    **{m: (O, None) for m in "outdoor_table_chair_set_01 wooden_picnic_table painted_wooden_bench planter_box_01".split()},
}


class Redirects(urllib.request.HTTPRedirectHandler):
    """Follows a redirect only to the hosts above."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.startswith(HOSTS):
            raise ValueError(f"redirected to an unexpected host: {newurl}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


OPENER = urllib.request.build_opener(Redirects)


def get(url: str, tries: int = 4) -> bytes:
    if not url.startswith(HOSTS):
        raise ValueError(f"unexpected host: {url}")
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "kitchen-assets"})
            return OPENER.open(request, timeout=120).read()
        except OSError:
            if attempt == tries - 1:
                raise
            time.sleep(2 * (attempt + 1))
    raise AssertionError


def files(slug: str) -> dict:
    return json.loads(get(f"{API}/files/{slug}"))


def recoloured(image: Image.Image, tone: str) -> Image.Image:
    pixels = np.asarray(image.convert("RGB"), dtype=np.float32)
    light = pixels @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    target = np.array([int(tone[i : i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)
    return Image.fromarray(np.clip(target * (light / light.mean())[..., None], 0, 255).astype(np.uint8))


def folder_of(slug: str, tone: str | None) -> Path:
    return TEXTURES / (slug if tone is None else f"{slug}_{tone[1:]}")


def texture(entry: tuple[str, str, str | None, bool]) -> None:
    slug, _label, tone, turn = entry
    folder = folder_of(slug, tone)
    if (folder / "thumb.webp").exists():
        return
    folder.mkdir(parents=True, exist_ok=True)
    listing = files(slug)
    for key, name in (("Diffuse", "color"), ("nor_gl", "normal"), ("Rough", "rough")):
        if key not in listing:
            continue
        # Roughness is read from the green channel, so grey stays three equal channels.
        image = Image.open(io.BytesIO(get(listing[key]["1k"]["jpg"]["url"]))).convert("L" if name == "rough" else "RGB").convert("RGB")
        image = image.resize((1024, 1024), Image.LANCZOS)
        if turn:
            image = image.transpose(Image.ROTATE_90)
            if name == "normal":
                red, green, blue = image.split()
                # A quarter turn to the left carries (x, y) to (-y, x).
                image = Image.merge("RGB", (green.point(lambda v: 255 - v), red, blue))
        if name == "color" and tone:
            image = recoloured(image, tone)
        save(folder, name, image)
    (folder / "thumb.webp.tmp").rename(folder / "thumb.webp")


def acg_folder(asset: str) -> Path:
    return TEXTURES / f"ambientcg_{asset.lower()}"


def acg_info(asset: str) -> dict:
    found = json.loads(get(f"{ACG}/api/v2/full_json?type=Material&id={asset}&include=downloadData"))["foundAssets"]
    if len(found) != 1 or found[0]["assetId"] != asset:
        raise SystemExit(f"not on ambientCG any more: {asset}")
    return found[0]


def acg_texture(asset: str, info: dict) -> None:
    folder = acg_folder(asset)
    if (folder / "thumb.webp").exists():
        return
    downloads = info["downloadFolders"]["default"]["downloadFiletypeCategories"]["zip"]["downloads"]
    link = next(d["downloadLink"] for d in downloads if d["attribute"] == "1K-JPG")
    # Read from the archive in memory, by the names ambientCG gives its maps: nothing is unpacked to disk.
    archive = zipfile.ZipFile(io.BytesIO(get(link)))
    members = {n.rsplit("_", 1)[-1].split(".")[0]: n for n in archive.namelist() if n.startswith(f"{asset}_1K-JPG_")}
    if "Color" not in members:
        raise SystemExit(f"no colour map in {asset}: {sorted(members)}")
    pictures = {
        name: Image.open(io.BytesIO(archive.read(members[key]))).convert("L" if name == "rough" else "RGB").convert("RGB")
        for key, name in (("Color", "color"), ("NormalGL", "normal"), ("Roughness", "rough"))
        if key in members
    }
    # One repeat serves both directions, so a picture that is not square would come out stretched.
    if pictures["color"].width != pictures["color"].height:
        raise SystemExit(f"{asset} is {pictures['color'].width} x {pictures['color'].height}, not square")
    folder.mkdir(parents=True, exist_ok=True)
    for name, image in pictures.items():
        save(folder, name, image.resize((1024, 1024), Image.LANCZOS))
    (folder / "thumb.webp.tmp").rename(folder / "thumb.webp")


def save(folder: Path, name: str, image: Image.Image) -> None:
    # Relief and gloss are soft by nature; a quarter of the pixels looks the same and loads in a quarter of the time.
    if name in ("rough", "normal"):
        image = image.resize((512, 512), Image.LANCZOS)
    image.save(folder / f"{name}.webp", quality=74, method=6)
    if name == "color":
        small = image.resize((1, 1), Image.BOX).getpixel((0, 0))
        (folder / "color.txt").write_text("#%02x%02x%02x" % small[:3])
        image.resize((128, 128), Image.LANCZOS).save(folder / "thumb.webp.tmp", "WEBP", quality=80)


def noise(seed: int, power: float, low: float = 0, size: int = 1024) -> np.ndarray:
    """Seamless noise: random phases with a 1/f**power spectrum."""
    rng = np.random.default_rng(seed)
    fy = np.fft.fftfreq(size)[:, None] * size
    fx = np.fft.fftfreq(size)[None, :] * size
    radius = np.hypot(fx, fy)
    amplitude = np.where(radius > low, 1 / np.maximum(radius, 1) ** power, 0)
    field = np.real(np.fft.ifft2(amplitude * np.exp(2j * np.pi * rng.random((size, size)))))
    return (field - field.mean()) / field.std()


def mix(dark: str, light: str, amount: np.ndarray) -> np.ndarray:
    a, b = (np.array([int(c[i : i + 2], 16) for i in (1, 3, 5)], dtype=np.float32) for c in (dark, light))
    return a + (b - a) * np.clip(amount, 0, 1)[..., None]


def marble(seed: int, base: str, cloud: str, vein: str) -> np.ndarray:
    ground = mix(cloud, base, 0.72 + 0.16 * noise(seed, 2.2))
    veins = np.zeros((1024, 1024))
    for i, (power, width, weight) in enumerate(((2.3, 0.022, 0.75), (2.0, 0.014, 0.4), (1.8, 0.01, 0.22))):
        line = np.exp(-np.abs(noise(seed + 11 + i, power)) / width)
        # Veins fade in and out instead of covering the slab evenly.
        veins += weight * line * np.clip(0.55 + 0.6 * noise(seed + 31 + i, 2.4), 0, 1)
    return ground + (mix(vein, vein, veins) - ground) * np.clip(veins, 0, 0.85)[..., None]


def granite(seed: int, dark: str, middle: str, light: str) -> np.ndarray:
    coarse, fine = noise(seed, 0.9, 18), noise(seed + 1, 0.5, 60)
    picture = mix(middle, light, 0.5 + 0.35 * coarse)
    spots = np.clip((fine - 0.9) * 2.2, 0, 1)[..., None]
    picture = picture * (1 - spots) + mix(dark, dark, fine) * spots
    flecks = np.clip((noise(seed + 2, 0.6, 50) - 1.5) * 2.5, 0, 1)[..., None]
    return picture * (1 - flecks) + 235 * flecks


def quartz(seed: int, base: str, shade: str) -> np.ndarray:
    return mix(shade, base, 0.82 + 0.07 * noise(seed, 0.3, 80) + 0.05 * noise(seed + 1, 2))


def terrazzo(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    image = Image.fromarray(mix("#d8d3ca", "#e9e5dd", 0.6 + 0.2 * noise(seed, 1.2)).astype(np.uint8))
    draw = ImageDraw.Draw(image)
    tones = ["#8d8478", "#b7a893", "#6f6a66", "#c9bba6", "#a3744f", "#f4f1ea", "#57616a"]
    for _ in range(900):
        x, y, size = rng.uniform(0, 1024), rng.uniform(0, 1024), rng.gamma(2.2, 4.5) + 3
        angles = np.sort(rng.uniform(0, 2 * np.pi, rng.integers(4, 8)))
        radii = size * rng.uniform(0.6, 1.1, len(angles))
        tone = tones[rng.integers(len(tones))]
        # Drawn at every wrapped position, so the tile repeats without a seam.
        for ox in (-1024, 0, 1024):
            for oy in (-1024, 0, 1024):
                points = [(x + ox + r * np.cos(a), y + oy + r * np.sin(a)) for a, r in zip(angles, radii)]
                draw.polygon(points, fill=tone)
    return np.asarray(image, dtype=np.float32)


def stone(name: str) -> None:
    folder = TEXTURES / name
    if (folder / "thumb.webp").exists():
        return
    folder.mkdir(parents=True, exist_ok=True)
    picture = {
        "marble_white": lambda: marble(3, "#f1efec", "#dcdad7", "#8b8c90"),
        "marble_black": lambda: marble(7, "#1d1d1f", "#2b2b2e", "#cfcac0"),
        "quartz_white": lambda: quartz(5, "#f0eeea", "#cfccc6"),
        "quartz_grey": lambda: quartz(6, "#b3b2b0", "#8a8987"),
        "granite_light": lambda: granite(21, "#4a4542", "#a49a8f", "#d9d2c8"),
        "granite_dark": lambda: granite(22, "#0f0f10", "#2c2d30", "#55575b"),
        "terrazzo": lambda: terrazzo(9),
    }[name]()
    save(folder, "color", Image.fromarray(np.clip(picture, 0, 255).astype(np.uint8)))
    (folder / "thumb.webp.tmp").rename(folder / "thumb.webp")


def model(slug: str, thumbnail: str) -> None:
    folder = ITEMS / slug
    if (folder / "model.glb").exists():
        return
    folder.mkdir(parents=True, exist_ok=True)
    entry = files(slug)["gltf"]["1k"]["gltf"]
    with tempfile.TemporaryDirectory() as name:
        work = Path(name)
        (work / "model.gltf").write_bytes(get(entry["url"]))
        for path, info in entry.get("include", {}).items():
            relative = PurePosixPath(path)
            if relative.is_absolute() or ".." in relative.parts:
                raise ValueError(f"unsafe path in {slug}: {path}")
            target = work / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(get(info["url"]))
        subprocess.run(
            ["npx", "--yes", GLTF_TRANSFORM, "optimize", str(work / "model.gltf"), str(work / "out.glb"),
             "--compress", "quantize", "--texture-compress", "webp", "--texture-size", "512",
             "--simplify-error", "0.001", "--instance", "false", "--palette", "false"],
            check=True, capture_output=True, cwd=work,
        )
        picture = Image.open(io.BytesIO(get(thumbnail))).convert("RGBA")
        picture.thumbnail((256, 256))
        picture.save(folder / "thumbnail.webp", quality=80)
        shutil.move(str(work / "out.glb"), folder / "model.glb")


def bounds(path: Path) -> tuple[list[float], list[float]]:
    """World-space box of a GLB, from accessor min/max and node transforms."""
    data = path.read_bytes()
    size = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20 : 20 + size])
    low, high = [1e9] * 3, [-1e9] * 3

    def matrix(node):
        if "matrix" in node:
            m = node["matrix"]
            return [m[0:4], m[4:8], m[8:12], m[12:16]]
        x, y, z, w = node.get("rotation", [0, 0, 0, 1])
        sx, sy, sz = node.get("scale", [1, 1, 1])
        tx, ty, tz = node.get("translation", [0, 0, 0])
        return [
            [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0],
            [2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0],
            [2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0],
            [tx, ty, tz, 1],
        ]

    def multiply(a, b):
        return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]

    scale = {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}

    def walk(index, parent):
        node = gltf["nodes"][index]
        world = multiply(matrix(node), parent)
        if "mesh" in node:
            for primitive in gltf["meshes"][node["mesh"]]["primitives"]:
                accessor = gltf["accessors"][primitive["attributes"]["POSITION"]]
                factor = scale.get(accessor["componentType"], 1) if accessor.get("normalized") else 1
                a = [v / factor for v in accessor["min"]]
                b = [v / factor for v in accessor["max"]]
                for corner in range(8):
                    p = [b[i] if corner >> i & 1 else a[i] for i in range(3)] + [1]
                    q = [sum(p[k] * world[k][j] for k in range(4)) for j in range(3)]
                    for i in range(3):
                        low[i], high[i] = min(low[i], q[i]), max(high[i], q[i])
        for child in node.get("children", []):
            walk(child, world)

    identity = [[1 if i == j else 0 for j in range(4)] for i in range(4)]
    for root in gltf["scenes"][gltf.get("scene", 0)]["nodes"]:
        walk(root, identity)
    return low, high


def pretty(slug: str) -> str:
    words = re.sub(r"_?\d+$", "", slug).replace("_", " ")
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", words).strip().capitalize()


def ts(value) -> str:
    """A value as TypeScript, written the way the formatter (biome) would."""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, str):
        return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"
    if isinstance(value, dict):
        rows = []
        for key, inner in value.items():
            name = key if re.fullmatch(r"[A-Za-z_$][\w$]*", key) else ts(key)
            rows.append(f"{name}: {ts(inner)},".replace("\n", "\n  "))
        return "{\n  " + "\n  ".join(rows) + "\n}"
    return json.dumps(value)


def main() -> None:
    materials_only = "--materials-only" in sys.argv[1:]
    models = json.loads(get(f"{API}/assets?t=models"))
    textures = json.loads(get(f"{API}/assets?t=textures"))
    wanted = {entry[0] for entry in MATERIALS.values()}
    extra_ph = {e[1] for e in EXTRA.values() if e[0] == PH}
    missing = [s for s in MODELS if s not in models] + [s for s in wanted | extra_ph if s not in textures]
    if missing:
        raise SystemExit(f"not on Poly Haven any more: {missing}")
    if len(EXTRA) != len({(e[0], e[1]) for e in EXTRA.values()}):
        raise SystemExit("two materials share one picture")
    extra_ac = sorted({e[1] for e in EXTRA.values() if e[0] == AC})
    with ThreadPoolExecutor(6) as pool:
        ambient = dict(zip(extra_ac, pool.map(acg_info, extra_ac)))

    with ThreadPoolExecutor(6) as pool:
        list(pool.map(texture, {folder_of(e[0], e[2]): e for e in MATERIALS.values()}.values()))
        list(pool.map(lambda slug: texture((slug, "", None, False)), sorted(extra_ph)))
        list(pool.map(lambda asset: acg_texture(asset, ambient[asset]), extra_ac))
    for name, _, _ in STONES.values():
        stone(name)

    if not materials_only:
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda s: model(s, models[s]["thumbnail_url"]), MODELS))
        write_items(models)

    table: dict[str, dict] = {}
    for material, (slug, label, tone, _turn) in MATERIALS.items():
        folder = folder_of(slug, tone)
        meters = (textures[slug].get("dimensions") or [1000, 1000])[0] / 1000
        table[material] = {
            "slug": folder.name,
            "label": label,
            "color": (folder / "color.txt").read_text(),
            "repeat": round(1 / max(0.2, meters), 3),
            "normal": (folder / "normal.webp").exists(),
            "rough": (folder / "rough.webp").exists(),
        }
    for material, (name, label, meters) in STONES.items():
        table[material] = {
            "slug": name,
            "label": label,
            "color": (TEXTURES / name / "color.txt").read_text(),
            "repeat": round(1 / meters, 3),
            "normal": False,
            "rough": False,
            "roughness": 0.28,
        }
    unsized = []
    for material, (site, asset, label, meters, *more) in EXTRA.items():
        if site == PH:
            folder, measured = folder_of(asset, None), (textures[asset].get("dimensions") or [0])[0] / 1000
        else:
            folder, measured = acg_folder(asset), (ambient[asset].get("dimensionX") or 0) / 100
        meters = meters or measured
        if not meters:
            unsized.append(f"{material} ({asset})")
            continue
        table[material] = {
            "slug": folder.name,
            "label": label,
            "color": (folder / "color.txt").read_text(),
            "repeat": round(1 / max(0.2, meters), 3),
            "normal": (folder / "normal.webp").exists(),
            "rough": (folder / "rough.webp").exists(),
            **(more[0] if more else {}),
        }
    if unsized:
        raise SystemExit("no size for: " + ", ".join(unsized))
    (ROOT / "packages/core/src/cc0-materials.ts").write_text(
        "// Generated by scripts/fetch-cc0-assets.py\n"
        f"export const CC0_MATERIALS: Record<string, unknown> = {ts(table)}\n"
    )
    write_credits(models, textures, ambient)
    print(len(MODELS), "models,", len(table), "materials")


def write_items(models: dict) -> None:
    items = []
    for slug, (category, attach) in MODELS.items():
        low, high = bounds(ITEMS / slug / "model.glb")
        size = [round(high[i] - low[i], 4) for i in range(3)]
        # Centred in plan. On the floor: standing on it. On a wall: back against it, hung at its own
        # middle. Under a ceiling: hanging from it.
        offset = [-(low[0] + high[0]) / 2, -low[1], -(low[2] + high[2]) / 2]
        if attach == "wall-side":
            offset[1], offset[2] = -(low[1] + high[1]) / 2, -low[2]
        if attach == "ceiling":
            offset[1] = -high[1]
        item = {
            "id": f"cc0-{slug.lower().replace('_', '-')}",
            "category": category,
            "name": pretty(slug),
            "tags": sorted(set(models[slug]["tags"]))[:8],
            "thumbnail": f"/items/cc0/{slug}/thumbnail.webp",
            "src": f"/items/cc0/{slug}/model.glb",
            "dimensions": [max(0.01, s) for s in size],
            "offset": [round(v, 4) for v in offset],
        }
        if attach:
            item["attachTo"] = attach
        elif any(w in slug.lower() for w in ("table", "console", "cabinet", "drawer")) and size[1] < 1.1:
            item["surface"] = {"height": size[1]}
        items.append(item)

    (ROOT / "packages/editor/src/components/ui/item-catalog/cc0-items.json").write_text(
        json.dumps(items, indent=1, ensure_ascii=False) + "\n"
    )


def write_credits(models: dict, textures: dict, ambient: dict) -> None:
    ph_license = "[CC0](https://polyhaven.com/license)"
    ac_license = "[CC0](https://docs.ambientcg.com/license/)"
    rows = []
    for material, (slug, label, _tone, _turn) in MATERIALS.items():
        rows.append((material, label, "Poly Haven", f"[{slug}](https://polyhaven.com/a/{slug})", ", ".join(textures[slug]["authors"]), ph_license))
    for material, (_name, label, _meters) in STONES.items():
        rows.append((material, label, "drawn by `scripts/fetch-cc0-assets.py`", "—", "Kitchen Studio", "own work"))
    for material, (site, asset, label, *_rest) in EXTRA.items():
        if site == PH:
            rows.append((material, label, "Poly Haven", f"[{asset}](https://polyhaven.com/a/{asset})", ", ".join(textures[asset]["authors"]), ph_license))
        else:
            rows.append((material, label, "ambientCG", f"[{asset}](https://ambientcg.com/view?id={asset})", "ambientCG", ac_license))
    (ROOT / "CC0_ASSETS.md").write_text(
        "# CC0 assets\n\n"
        "Every model and texture here is public domain (CC0 1.0), from [Poly Haven](https://polyhaven.com/license)"
        " and [ambientCG](https://docs.ambientcg.com/license/). Credit is not required; thank you to the authors."
        " `scripts/fetch-cc0-assets.py` downloads them again and writes this file.\n\n"
        f"## Materials ({len(rows)})\n\n| Material id | Name | Source | Page | Authors | License |\n|---|---|---|---|---|---|\n"
        + "".join(f"| `{m}` | {n} | {s} | {page} | {a} | {lic} |\n" for m, n, s, page, a, lic in rows)
        + f"\n## Models ({len(MODELS)})\n\n| Model | Authors | License |\n|---|---|---|\n"
        + "".join(f"| [{s}](https://polyhaven.com/a/{s}) | {', '.join(models[s]['authors'])} | {ph_license} |\n" for s in MODELS)
    )


if __name__ == "__main__":
    main()
