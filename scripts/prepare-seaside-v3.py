"""海边小世界 V3：从 art-resources/seaside-v3 三时段原生 2816×1408 母版导出全套响应式 WebP（含原生 2x 高清版），
并基于新的白天插画重新生成桌面/手机 WebGL 动效蒙版（R=海水、G=枝叶、B=天空）。

三套图严格像素级对齐、2:1 构图，手机版沿用原版同一裁切区间（u: 430/1774 .. 1095/1774，3:4 比例）。
用法：python scripts/prepare-seaside-v3.py   （需要 Pillow）
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "art-resources/seaside-v3"
OUT = ROOT / "site/assets/hero"

CROP_U0 = 430 / 1774

SOURCES = [
    ("day", "Gemini_Generated_Image_519fc5c7ff627e9e.jpeg", "hero-seaside-desktop", "hero-seaside-mobile-crop"),
    ("dusk", "Gemini_Generated_Image_9b4e49c1dc0c5803.jpeg", "hero-seaside-desktop-dusk", "hero-seaside-mobile-dusk"),
    ("night", "Gemini_Generated_Image_cd26a42ba87b8692.jpeg", "hero-seaside-desktop-night", "hero-seaside-mobile-night"),
]


def downscale_crisp(im: Image.Image, size: tuple[int, int], percent: int = 25) -> Image.Image:
    out = im.resize(size, Image.LANCZOS)
    if percent > 0:
        y, cb, cr = out.convert("YCbCr").split()
        y = y.filter(ImageFilter.UnsharpMask(radius=0.6, percent=percent, threshold=2))
        out = Image.merge("YCbCr", (y, cb, cr)).convert("RGB")
    return out


def crop_mobile(desktop: Image.Image, target_w: int) -> Image.Image:
    w, h = desktop.size
    x0 = round(w * CROP_U0)
    x1 = x0 + target_w
    if x1 > w:
        x1 = w
        x0 = w - target_w
    return desktop.crop((x0, 0, x1, h))


def export_hero_images() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for time, filename, desk_stem, mob_stem in SOURCES:
        src_path = SRC / filename
        base = Image.open(src_path).convert("RGB")
        assert base.size == (2816, 1408), f"{src_path}: unexpected size {base.size}"

        d1200 = downscale_crisp(base, (1200, 600), percent=20)
        d1x = downscale_crisp(base, (1774, 887), percent=25)
        d2x = base  # 原生 2816×1408，零插值放大
        m1x = crop_mobile(d1x, 665)
        m2x = crop_mobile(d2x, 1056)  # 原生 1056×1408 (3:4)

        outputs = [
            (f"{desk_stem}-1200.webp", d1200, 86),
            (f"{desk_stem}.webp", d1x, 86),
            (f"{desk_stem}-2x.webp", d2x, 85),
            (f"{mob_stem}.webp", m1x, 86),
            (f"{mob_stem}-2x.webp", m2x, 85),
        ]
        for fname, im, q in outputs:
            dest = OUT / fname
            im.save(dest, "WEBP", quality=q, method=6)
            print(f"{fname:38s} {im.size[0]:4d}x{im.size[1]:<4d} {dest.stat().st_size // 1024:4d} KB")


# ---------- WebGL 蒙版生成 ----------
def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


MASK_SCENES = {
    "hero-seaside-desktop": {
        "horizon": 0.436,
        "width": 600,
        "water_exclude": [
            [(0, 0.43), (0.24, 0.43), (0.24, 1), (0, 1)],
            [(0.2, 0.62), (0.28, 0.68), (0.66, 0.79), (0.67, 1), (0.2, 1)],
            [(0.67, 0.43), (1, 0.43), (1, 0.56), (0.8, 0.56), (0.74, 0.505), (0.67, 0.505)],
            [(0.664, 0.5), (0.688, 0.6), (0.688, 0.64), (0.645, 0.64), (0.645, 0.6)],
            rect(0.5, 0.455, 0.528, 0.52),
            rect(0.577, 0.45, 0.59, 0.48),
        ],
        "foliage": [
            rect(0, 0, 0.5, 0.38),
            rect(0, 0.38, 0.26, 1),
            [(0.22, 0.55), (0.62, 0.55), (0.66, 0.79), (0.28, 0.68)],
            [(0.66, 0.7), (1, 0.66), (1, 1), (0.67, 1)],
        ],
        "static": [
            [(0.2, 0.62), (0.28, 0.68), (0.66, 0.79), (0.67, 1), (0.2, 1)],
            rect(0.06, 0.55, 0.23, 0.86),
            rect(0.32, 0.64, 0.42, 0.73),
            rect(0.01, 0.19, 0.13, 0.51),
        ],
        "sky": [
            [(0.17, 0), (1, 0), (1, 0.22), (0.9, 0.26), (0.8, 0.29), (0.7, 0.34), (0.6, 0.37),
             (0.5, 0.36), (0.4, 0.31), (0.3, 0.26), (0.2, 0.23), (0.17, 0.2)],
        ],
        "sky_exclude": [rect(0.79, 0.26, 0.835, 0.46)],
    },
    "hero-seaside-mobile-crop": {
        "horizon": 0.437,
        "width": 300,
        "water_exclude": [
            [(0, 0.43), (0.26, 0.43), (0.26, 0.53), (0, 0.6)],
            [(0, 0.6), (0.55, 0.68), (1, 0.74), (1, 1), (0, 1)],
            [(0.722, 0.455), (0.752, 0.505), (0.752, 0.522), (0.7, 0.522), (0.7, 0.505)],
            rect(0.905, 0.45, 0.925, 0.475),
            rect(0.9, 0.485, 1, 0.51),
        ],
        "foliage": [
            rect(0, 0, 0.62, 0.37),
            [(0, 0.47), (1, 0.52), (1, 0.75), (0.55, 0.68), (0, 0.6)],
        ],
        "static": [
            [(0, 0.6), (0.55, 0.68), (1, 0.74), (1, 1), (0, 1)],
            rect(0.08, 0.44, 0.27, 0.53),
            rect(0.22, 0.64, 0.42, 0.72),
        ],
        "sky": [
            [(0, 0), (1, 0), (1, 0.4), (0.8, 0.39), (0.6, 0.37), (0.45, 0.36), (0.3, 0.32),
             (0.15, 0.29), (0, 0.29)],
        ],
        "sky_exclude": [],
    },
}


def is_water(r: int, g: int, b: int) -> bool:
    if min(r, g, b) > 205 and r - b < 20:
        return True
    if b < r - 6:
        return False
    return b > r + 22 or min(r, g, b) > 188


def is_leaf(r: int, g: int, b: int) -> bool:
    return max(r, g, b) - min(r, g, b) > 45 and g > b + 35 and g >= r * 0.86


def region(size, include, exclude=()):
    img = Image.new("L", size, 0)
    draw = ImageDraw.Draw(img)
    w, h = size
    for poly in include:
        draw.polygon([(x * w, y * h) for x, y in poly], fill=255)
    for poly in exclude:
        draw.polygon([(x * w, y * h) for x, y in poly], fill=0)
    return img


def by_color(small, test, area):
    out = Image.new("L", small.size, 0)
    src, dst, inside = small.load(), out.load(), area.load()
    for y in range(small.height):
        for x in range(small.width):
            if inside[x, y] and test(*src[x, y]):
                dst[x, y] = 255
    return out


def export_masks() -> None:
    for name, cfg in MASK_SCENES.items():
        width = cfg["width"]
        with Image.open(OUT / f"{name}.webp") as im:
            height = round(im.height * width / im.width)
            small = im.convert("RGB").resize((width, height), Image.LANCZOS)
        size = small.size

        below = region(size, [rect(0, cfg["horizon"] + 1 / height, 1, 1)], cfg["water_exclude"])
        water = by_color(small, is_water, below)
        water = water.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MinFilter(3))
        water = water.filter(ImageFilter.GaussianBlur(1.6))

        leaf_area = region(size, cfg["foliage"], cfg["static"])
        leaves = by_color(small, is_leaf, leaf_area)
        leaves = leaves.filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.MaxFilter(3))
        guard = region(size, cfg["static"]).filter(ImageFilter.MaxFilter(5))
        leaves = Image.composite(Image.new("L", size, 0), leaves, guard)
        leaves = leaves.filter(ImageFilter.GaussianBlur(1.2))

        sky_area = region(size, cfg["sky"], cfg["sky_exclude"])
        leaf_near = by_color(small, is_leaf, sky_area).filter(ImageFilter.MaxFilter(9))
        sky = Image.composite(Image.new("L", size, 0), sky_area, leaf_near)
        sky = sky.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(6))

        out = Image.merge("RGB", (water, leaves, sky))
        dest = OUT / f"{name}-mask.png"
        out.save(dest, optimize=True)
        print(f"mask {dest.relative_to(ROOT)} {out.size} {dest.stat().st_size // 1024} KB")


if __name__ == "__main__":
    export_hero_images()
    export_masks()
