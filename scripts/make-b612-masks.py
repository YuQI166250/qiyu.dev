"""生成 B-612 星空小世界 WebGL 着色器用的 RGB 分层蒙版。

R = 翻涌流动的宇宙星海与星河波涛（柔和羽化，排除山崖、草坡、树、椅、玫瑰、狐狸、两颗小行星）
G = 随星风轻摆的树冠枝叶、飘动黄围巾尾端与前景麦穗/花梢
B = 缓慢流动呼吸的银河星云带（大羽化，排除弯月、双翼飞机、树冠、两颗小行星）

用法：python scripts/make-b612-masks.py
"""
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
HERO = ROOT / "site/assets/hero"


def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def circle_poly(cx, cy, rx, ry, n=28):
    return [(cx + rx * math.cos(2 * math.pi * i / n), cy + ry * math.sin(2 * math.pi * i / n)) for i in range(n)]


SCENES = {
    "hero-b612-desktop": {
        "width": 600,
        # 宇宙星海波涛与右侧翻涌星云流（贴合画中真实星海轮廓）
        "sea_include": [
            [(0.24, 0.54), (0.46, 0.54), (0.64, 0.53), (0.82, 0.44), (1.0, 0.34),
             (1.0, 0.78), (0.84, 0.80), (0.65, 0.85), (0.53, 0.81),
             (0.43, 0.72), (0.31, 0.64), (0.24, 0.62)],
        ],
        "sea_exclude": [
            [(0.0, 0.42), (0.18, 0.46), (0.25, 0.65), (0.0, 0.68)],  # 左侧山崖与树干
            [(0.18, 0.25), (0.40, 0.25), (0.41, 0.52), (0.27, 0.55), (0.21, 0.70), (0.18, 0.47)],  # 树
            [(0.0, 0.59), (0.26, 0.62), (0.37, 0.60), (0.44, 0.74), (0.46, 0.70), (0.53, 0.70),
             (0.55, 0.80), (0.66, 0.83), (0.82, 0.80), (1.0, 0.76), (1.0, 1.0), (0.0, 1.0)],  # 草坡、椅、玫瑰、狐狸
            circle_poly(0.685, 0.577, 0.020, 0.033),
            circle_poly(0.845, 0.450, 0.019, 0.032),
        ],
        "foliage_include": [
            [(0.18, 0.26), (0.395, 0.26), (0.405, 0.515), (0.28, 0.52), (0.18, 0.48)],  # 整片树冠
            [(0.0, 0.67), (0.265, 0.71), (0.265, 0.90), (0.0, 0.91)],  # 左下野花麦穗
            [(0.55, 0.76), (0.96, 0.72), (0.96, 0.90), (0.55, 0.91)],  # 右下麦穗
        ],
        "scarf_include": [
            [(0.288, 0.622), (0.360, 0.622), (0.360, 0.682), (0.288, 0.682)],  # 飘动黄围巾尾段
        ],
        "foliage_static": [
            rect(0.218, 0.51, 0.268, 0.72),   # 树干
            rect(0.265, 0.60, 0.292, 0.77),   # 椅背左侧立柱
            rect(0.265, 0.678, 0.335, 0.775), # 椅面与椅腿
            rect(0.325, 0.665, 0.435, 0.81),  # 玫瑰罩与石块
            rect(0.458, 0.70, 0.535, 0.86),   # 小狐狸
        ],
        "nebula_include": [
            [(0.44, 0.52), (0.62, 0.30), (0.86, 0.0), (1.0, 0.0), (1.0, 0.38), (0.68, 0.52)],
        ],
        "nebula_exclude": [
            circle_poly(0.728, 0.148, 0.056, 0.095),  # 弯月
            circle_poly(0.845, 0.450, 0.026, 0.044),  # 小行星 2
            rect(0.18, 0.25, 0.41, 0.54),             # 树冠
        ],
    },
    "hero-b612-mobile": {
        "width": 320,
        "sea_include": [
            [(0.12, 0.585), (1.0, 0.585), (1.0, 0.84), (0.72, 0.84),
             (0.54, 0.80), (0.44, 0.74), (0.36, 0.68), (0.12, 0.66)],
        ],
        "sea_exclude": [
            [(0.0, 0.49), (0.14, 0.55), (0.16, 0.74), (0.0, 0.74)],
            [(0.03, 0.27), (0.50, 0.27), (0.50, 0.54), (0.24, 0.59), (0.21, 0.74), (0.12, 0.74), (0.14, 0.56), (0.03, 0.48)],
            [(0.0, 0.63), (0.25, 0.64), (0.40, 0.66), (0.51, 0.75), (0.55, 0.72), (0.71, 0.72),
             (0.75, 0.82), (1.0, 0.78), (1.0, 1.0), (0.0, 1.0)],
            circle_poly(0.663, 0.522, 0.032, 0.025),
            circle_poly(0.903, 0.411, 0.034, 0.027),
        ],
        "foliage_include": [
            [(0.03, 0.27), (0.50, 0.27), (0.50, 0.54), (0.24, 0.56), (0.03, 0.49)],
            [(0.0, 0.74), (0.30, 0.76), (0.30, 0.96), (0.0, 0.96)],
            [(0.72, 0.74), (1.0, 0.72), (1.0, 0.96), (0.72, 0.96)],
        ],
        "scarf_include": [
            [(0.258, 0.658), (0.398, 0.658), (0.398, 0.704), (0.258, 0.704)],
        ],
        "foliage_static": [
            rect(0.11, 0.52, 0.23, 0.75),
            rect(0.21, 0.63, 0.28, 0.79),
            rect(0.21, 0.70, 0.35, 0.79),
            rect(0.35, 0.69, 0.52, 0.84),
            rect(0.55, 0.72, 0.71, 0.90),
        ],
        "nebula_include": [
            [(0.42, 0.54), (0.60, 0.28), (0.85, 0.04), (1.0, 0.02), (1.0, 0.46), (0.66, 0.56)],
        ],
        "nebula_exclude": [
            circle_poly(0.736, 0.131, 0.080, 0.062),
            circle_poly(0.903, 0.411, 0.038, 0.030),
            circle_poly(0.663, 0.522, 0.036, 0.028),
            rect(0.03, 0.27, 0.51, 0.55),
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


def is_cosmic_sea(r, g, b):
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    if b > r + 8 and lum > 34:
        return True
    if b > 62 and g > 46:
        return True
    if lum > 110 and r > 100 and g > 92:
        return True
    return False


def is_foliage(r, g, b):
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    # 树冠深绿与亮绿、麦穗金黄
    if r > b + 14 and g > b + 8 and lum > 42:
        return True
    if g >= b - 4 and g >= r - 6 and lum > 22:
        return True
    return False


def is_scarf(r, g, b):
    return r > 115 and g > 90 and r > b + 28


def is_nebula(r, g, b):
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    return lum > 44 and b > 65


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

        # R: 宇宙星海（贴合星海波涛，大羽化零硬边）
        sea_area = poly_mask(size, cfg["sea_include"], cfg["sea_exclude"])
        sea = filter_color(small, sea_area, is_cosmic_sea)
        sea = sea.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MedianFilter(5))
        sea_guard = poly_mask(size, cfg["sea_exclude"]).filter(ImageFilter.MaxFilter(5))
        sea = Image.composite(Image.new("L", size, 0), sea, sea_guard)
        sea = sea.filter(ImageFilter.GaussianBlur(4.2))

        # G: 树冠 + 麦穗花梢 + 围巾尾
        fol_area = poly_mask(size, cfg["foliage_include"], cfg["foliage_static"])
        fol = filter_color(small, fol_area, is_foliage)
        scarf_area = poly_mask(size, cfg["scarf_include"])
        scarf = filter_color(small, scarf_area, is_scarf)
        # 合并围巾到 G 通道
        fol_px, sc_px = fol.load(), scarf.load()
        for y in range(h):
            for x in range(w):
                if sc_px[x, y] > fol_px[x, y]:
                    fol_px[x, y] = sc_px[x, y]
        fol = fol.filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.MaxFilter(3))
        fol_guard = poly_mask(size, cfg["foliage_static"]).filter(ImageFilter.MaxFilter(3))
        fol = Image.composite(Image.new("L", size, 0), fol, fol_guard)
        fol = fol.filter(ImageFilter.GaussianBlur(1.4))

        # B: 银河星云带（只取星云高亮区 + 大柔化）
        neb_area = poly_mask(size, cfg["nebula_include"], cfg["nebula_exclude"])
        neb = filter_color(small, neb_area, is_nebula)
        neb = neb.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(10.0))

        mask = Image.merge("RGB", (sea, fol, neb))
        dest = HERO / f"{name}-mask.png"
        mask.save(dest, optimize=True)
        print(f"wrote {dest.relative_to(ROOT)} {mask.size} ({dest.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
