"""生成 B-612 星空小世界 V4（绚丽浪漫星象台 4K 原画）WebGL 着色器用的 RGB 分层蒙版。

R = 深空星云微光雾气（柔和羽化，排除石盘露台、岩崖、观星椅、玫瑰罩、小狐狸、银蓝星环行星及灯塔小行星）
G = 向左飘动的金黄围巾尾端（V4 前景为石台，不含摇摆草花）
B = 缓慢呼吸流动的斜向银河星云带与极光云缕（排除行星本体及前景物体）

用法：python scripts/make-b612-masks.py
"""
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
HERO = ROOT / "site/assets/hero"


def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def circle_poly(cx, cy, rx, ry, n=32):
    return [(cx + rx * math.cos(2 * math.pi * i / n), cy + ry * math.sin(2 * math.pi * i / n)) for i in range(n)]


SCENES = {
    "hero-b612-desktop": {
        "width": 600,
        "sea_include": [
            [(0.0, 0.25), (1.0, 0.05), (1.0, 0.90), (0.0, 0.70)],
        ],
        "sea_exclude": [
            [(0.0, 0.66), (0.68, 0.66), (0.76, 1.0), (0.0, 1.0)],
            circle_poly(0.781, 0.610, 0.105, 0.085),
            circle_poly(0.897, 0.746, 0.036, 0.056),
        ],
        "foliage_include": [],
        "scarf_include": [
            [(0.080, 0.625), (0.205, 0.625), (0.205, 0.695), (0.080, 0.695)],
        ],
        "foliage_static": [
            rect(0.158, 0.522, 0.314, 0.855),
            rect(0.318, 0.674, 0.383, 0.852),
            rect(0.586, 0.665, 0.652, 0.856),
        ],
        "nebula_include": [
            [(0.02, 0.26), (0.56, 0.02), (0.98, 0.04), (0.98, 0.46), (0.38, 0.68), (0.02, 0.58)],
        ],
        "nebula_exclude": [
            circle_poly(0.781, 0.610, 0.112, 0.095),
            rect(0.158, 0.522, 0.314, 0.855),
            rect(0.318, 0.674, 0.383, 0.852),
            rect(0.586, 0.665, 0.652, 0.856),
        ],
    },
    "hero-b612-mobile": {
        "width": 320,
        "sea_include": [
            [(0.0, 0.22), (1.0, 0.08), (1.0, 0.86), (0.0, 0.68)],
        ],
        "sea_exclude": [
            [(0.0, 0.68), (0.82, 0.68), (0.88, 1.0), (0.0, 1.0)],
            circle_poly(0.751, 0.541, 0.155, 0.062),
            circle_poly(0.884, 0.645, 0.042, 0.045),
        ],
        "foliage_include": [],
        "scarf_include": [
            [(0.030, 0.660), (0.218, 0.660), (0.218, 0.722), (0.030, 0.722)],
        ],
        "foliage_static": [
            rect(0.145, 0.588, 0.372, 0.848),
            rect(0.370, 0.687, 0.458, 0.838),
            rect(0.706, 0.692, 0.790, 0.818),
        ],
        "nebula_include": [
            [(0.02, 0.24), (0.52, 0.04), (0.98, 0.06), (0.98, 0.44), (0.34, 0.64), (0.02, 0.56)],
        ],
        "nebula_exclude": [
            circle_poly(0.751, 0.541, 0.162, 0.072),
            rect(0.145, 0.588, 0.372, 0.848),
            rect(0.370, 0.687, 0.458, 0.838),
            rect(0.706, 0.692, 0.790, 0.818),
        ],
    },
}


def poly_mask(size, include, exclude=()):
    w, h = size
    m = Image.new("L", size, 0)
    d = ImageDraw.Draw(m)
    for p in include:
        d.polygon([(x * w, y * h) for x, y in p], fill=255)
    for p in exclude:
        d.polygon([(x * w, y * h) for x, y in p], fill=0)
    return m


def is_cosmic_cloud(r, g, b):
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    return lum > 30 and b > 42


def is_scarf(r, g, b):
    return r > 105 and g > 80 and r > b + 24


def is_nebula(r, g, b):
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    return lum > 38 and (b > 56 or r > 70)


def filter_color(im, area, pred):
    out = Image.new("L", im.size, 0)
    sp, ap, dp = im.load(), area.load(), out.load()
    for y in range(im.height):
        for x in range(im.width):
            if ap[x, y] and pred(*sp[x, y]):
                dp[x, y] = 255
    return out


def main():
    for name, cfg in SCENES.items():
        with Image.open(HERO / f"{name}.webp") as im:
            w = cfg["width"]
            h = round(im.height * w / im.width)
            small = im.convert("RGB").resize((w, h), Image.LANCZOS)
        size = small.size

        # R: 深空星云微光雾气
        sea_area = poly_mask(size, cfg["sea_include"], cfg["sea_exclude"])
        sea = filter_color(small, sea_area, is_cosmic_cloud)
        sea = sea.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MedianFilter(5))
        sea_guard = poly_mask(size, cfg["sea_exclude"]).filter(ImageFilter.MaxFilter(5))
        sea = Image.composite(Image.new("L", size, 0), sea, sea_guard)
        sea = sea.filter(ImageFilter.GaussianBlur(5.0))

        # G: 仅飘动的金黄围巾尾端
        scarf_area = poly_mask(size, cfg["scarf_include"])
        fol = filter_color(small, scarf_area, is_scarf)
        fol = fol.filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.MaxFilter(3))
        fol = fol.filter(ImageFilter.GaussianBlur(1.4))

        # B: 斜向银河星云带与极光云缕
        neb_area = poly_mask(size, cfg["nebula_include"], cfg["nebula_exclude"])
        neb = filter_color(small, neb_area, is_nebula)
        neb = neb.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(9.5))

        mask = Image.merge("RGB", (sea, fol, neb))
        dest = HERO / f"{name}-mask.png"
        mask.save(dest, optimize=True)
        print(f"wrote {dest.relative_to(ROOT)} {mask.size} ({dest.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
