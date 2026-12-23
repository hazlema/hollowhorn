"""Turns the raw generated images into game-ready textures under public/.

Usage: python3 tools/build-art.py <folder with the raw PNGs>
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

RAW = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / "public"
(OUT / "textures").mkdir(parents=True, exist_ok=True)
(OUT / "art").mkdir(parents=True, exist_ok=True)


def load(name):
    return Image.open(RAW / f"{name}.png").convert("RGB")


def save(img, rel, quality=86):
    img.save(OUT / rel, quality=quality, method=6)
    print(rel, img.size, f"{(OUT / rel).stat().st_size // 1024} KB")


def blur(a, r):
    """Wrap-around gaussian blur, so normal maps stay tileable."""
    h, w = a.shape
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    k = np.exp(-2 * (np.pi * r) ** 2 * (fx**2 + fy**2))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * k))


def normal_map(img, strength):
    """Fake a height field from brightness: dark mortar sits low, pale stone sits high."""
    g = np.asarray(img.convert("L"), dtype=np.float64) / 255
    h = 0.55 * blur(g, 1.2) + 0.9 * (blur(g, 4) - blur(g, 40)) + 0.5 * blur(g, 10)
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8))


def tileable(img, band=0.14):
    """Cross-fade each edge with its wrapped-around neighbour to hide the seam."""
    a = np.asarray(img, dtype=np.float64)
    for axis in (0, 1):
        n = a.shape[axis]
        b = int(n * band)
        a = np.moveaxis(a, axis, 0)
        t = np.linspace(0, 1, b)[:, None, None]
        t = t * t * (3 - 2 * t)
        body = a[: n - b].copy()
        body[:b] = a[:b] * t + a[n - b :] * (1 - t)
        a = np.moveaxis(body, 0, axis)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


# Walls: a panel is 5 m wide and 5.6 m tall.
for floor in "123":
    for v in "abc":
        img = load(f"wall{floor}{v}")
        w, h = img.size
        keep = int(w * 5.6 / 5)
        top = 0 if floor == "1" else (h - keep) // 2 if floor == "2" else 0
        img = img.crop((0, top, w, top + keep)).resize((1024, 1024), Image.LANCZOS)
        save(img, f"textures/wall{floor}{v}.webp")
        save(normal_map(img, 5.0), f"textures/wall{floor}{v}_n.webp", 80)

for floor in "123":
    img = tileable(load(f"floor{floor}")).resize((1024, 1024), Image.LANCZOS)
    save(img, f"textures/floor{floor}.webp")
    save(normal_map(img, 5.0), f"textures/floor{floor}_n.webp", 80)

# Paint atlas, 4x3 cells, brightness = alpha.
# Rows 0-1, columns 0-2 hold the stencils. Column 3 and row 2 hold spray blobs and a drip.
C = 256
atlas = np.zeros((C * 3, C * 4))
sheet = np.asarray(load("stencils").convert("L").resize((C * 6, C * 4), Image.LANCZOS), dtype=np.float64) / 255
rng = np.random.default_rng(7)
yy, xx = np.mgrid[0:C, 0:C]
yy = (yy + 0.5) / C * 2 - 1
xx = (xx + 0.5) / C * 2 - 1
edge = np.clip((1 - np.maximum(abs(xx), abs(yy))) * 12, 0, 1)
for r in range(2):
    for c in range(3):
        cell = sheet[r * 2 * C : (r + 1) * 2 * C, c * 2 * C : (c + 1) * 2 * C]
        cell = np.asarray(Image.fromarray((cell * 255).astype(np.uint8)).resize((C, C), Image.LANCZOS)) / 255.0
        atlas[r * C : (r + 1) * C, c * C : (c + 1) * C] = np.clip((cell - 0.04) * 1.08, 0, 1) * edge


def blob(seed, core):
    g = np.random.default_rng(seed)
    r = np.sqrt(xx**2 + yy**2)
    a = np.clip(1 - r / core, 0, 1) ** 0.8 * 0.95
    a += np.exp(-(r**2) * 7) * 0.35
    for _ in range(260):  # overspray speckle
        ang, rad = g.uniform(0, 6.283), abs(g.normal(0, 0.42))
        px, py, s = np.cos(ang) * rad, np.sin(ang) * rad, g.uniform(0.006, 0.02)
        a = np.maximum(a, np.clip(1.4 - np.sqrt((xx - px) ** 2 + (yy - py) ** 2) / s, 0, 1) * g.uniform(0.4, 0.9))
    return np.clip(a, 0, 1) * edge


for (r, c), seed, core in [((0, 3), 1, 0.62), ((1, 3), 2, 0.55), ((2, 0), 3, 0.66), ((2, 1), 4, 0.58)]:
    atlas[r * C : (r + 1) * C, c * C : (c + 1) * C] = blob(seed, core)
# A dripless arrow for pointing sideways: opening the shape removes anything as thin as a drip.
arrow = Image.fromarray((atlas[:C, :C] * 255).astype(np.uint8))
solid = arrow.filter(ImageFilter.MinFilter(13)).filter(ImageFilter.MaxFilter(13)).filter(ImageFilter.GaussianBlur(5))
keep = np.clip(np.asarray(solid) / 255 * 2.6, 0, 1)
atlas[2 * C : 3 * C, 3 * C : 4 * C] = atlas[:C, :C] * keep
v = (yy + 1) / 2  # 0 at the top of a drip, 1 at its bead
half = 0.16 + 0.10 * np.exp(-((v - 0.9) ** 2) * 160)
drip = np.clip((half - abs(xx)) * 14, 0, 1) * np.clip((0.97 - v) * 30, 0, 1)
atlas[2 * C : 3 * C, 2 * C : 3 * C] = drip
save(Image.fromarray((atlas * 255).astype(np.uint8)).convert("RGB"), "textures/paint.webp", 92)


def cut_out(img, thresh=18):
    """Key out the black backdrop from the outside in, keeping dark areas inside the object."""
    flood = img.filter(ImageFilter.GaussianBlur(1)).copy()
    w, h = flood.size
    for p in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1), (w // 2, 0), (w // 2, h - 1), (0, h // 2), (w - 1, h // 2)]:
        ImageDraw.floodfill(flood, p, (255, 0, 255), thresh=thresh)
    f = np.asarray(flood).astype(int)
    mask = ~((f[..., 0] == 255) & (f[..., 1] == 0) & (f[..., 2] == 255))
    m = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.2))
    out = img.convert("RGBA")
    out.putalpha(m)
    return out


icons = load("icons")
iw, ih = icons.size[0] // 3, icons.size[1] // 2
for i, name in enumerate(["bolts", "medkit", "key", "map", "paint", "seal"]):
    x, y = i % 3, i // 3
    cell = icons.crop((x * iw + 6, y * ih + 6, (x + 1) * iw - 6, (y + 1) * ih - 6))
    cell = cut_out(cell)
    box = cell.getchannel("A").point(lambda a: 255 if a > 40 else 0).getbbox()
    cell = cell.crop(box)
    side = max(cell.size)
    sq = Image.new("RGBA", (side, side))
    sq.paste(cell, ((side - cell.size[0]) // 2, (side - cell.size[1]) // 2))
    save(sq.resize((192, 192), Image.LANCZOS), f"art/icon_{name}.webp", 90)

def nine(name, rows, cols):
    """Nine pictures on one 3 by 3 sheet. The painter kept to the grid only roughly, so say where to cut."""
    img = load(name)
    sheet9 = Image.new("RGBA", (576, 576))
    for i in range(9):
        x, y = i % 3, i // 3
        cell = cut_out(img.crop((cols[x], rows[y], cols[x + 1], rows[y + 1])), 14)
        box = cell.getchannel("A").point(lambda a: 255 if a > 40 else 0).getbbox()
        cell = cell.crop(box)
        k = 176 / max(cell.size)
        cell = cell.resize((round(cell.size[0] * k), round(cell.size[1] * k)), Image.LANCZOS)
        sheet9.paste(cell, (x * 192 + (192 - cell.size[0]) // 2, y * 192 + (192 - cell.size[1]) // 2))
    save(sheet9, f"textures/{name}.webp", 90)


nine("relics", (0, 418, 885, 1360), (0, 450, 940, 1360))
nine("goods", (0, 440, 872, 1360), (0, 438, 908, 1360))

tap = load("tapestries")
tw, th = tap.size[0] // 3, tap.size[1] // 2
strip = Image.new("RGB", (512 * 3, 512 * 2))
for i in range(6):
    x, y = i % 3, i // 3
    cell = tap.crop((x * tw + 4, y * th + 4, (x + 1) * tw - 4, (y + 1) * th - 4)).resize((512, 512), Image.LANCZOS)
    strip.paste(cell, (x * 512, y * 512))
save(strip, "textures/tapestries.webp")

sky = load("sky")
sky = Image.fromarray(np.asarray(tileable(sky, 0.08).resize((2048, 1024), Image.LANCZOS)))
save(sky, "textures/sky.webp", 88)

parch = cut_out(load("parchment").resize((1024, 1024), Image.LANCZOS), 30)
save(parch, "art/parchment.webp", 88)
for n in ["keyart", "death", "victory"]:
    save(load(n).resize((1920, 1080), Image.LANCZOS), f"art/{n}.webp", 84)
