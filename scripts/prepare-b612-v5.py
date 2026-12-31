"""B-612 星空小世界 V5：在 V4 原画上加粉紫星云、悬崖下的发光云海、地平线霞光、碎星和柔光，导出首屏全套图片。

原画（art-resources/b612-v4）只读不改；新增的光只落在天空里，不会糊到椅子、玫瑰、狐狸和行星上。
同时导出 WebGL 用的天空蒙版 hero-b612-*-sky.webp：R 天空 · G 彗尾 · B 石台金线。

用法：python scripts/prepare-b612-v5.py [desktop|mobile]   （需要 Pillow、numpy、scipy）
之后重新运行 make-b612-share.py。make-b612-masks.py 的蒙版是按 V4 做的，构图没变，不用重做。
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "art-resources/b612-v4"
OUT = ROOT / "site/assets/hero"

# 坐标都是占画面的比例。land 是石台和岩崖的轮廓；things 是一定属于前景的部分；planet / isle 是天上的实体
SCENES = {
    "desktop": {
        "src": "Gemini_Generated_Image_7b60417062518735.jpeg",
        "land": [(0, .737), (.031, .712), (.069, .713), (.106, .727), (.169, .722), (.25, .716), (.375, .715), (.47, .729),
                 (.51, .727), (.556, .76), (.594, .772), (.65, .783), (.678, .79), (.685, .81), (.71, .825), (.719, .876),
                 (.756, .899), (.792, 1), (0, 1)],
        "things": [
            [(.169, .533), (.221, .541), (.243, .70), (.19, .68)],
            [(.245, .652), (.312, .640), (.300, .712), (.25, .712)],
            [(.100, .655), (.120, .648), (.150, .666), (.176, .655), (.176, .674), (.145, .678), (.118, .662)],
            [(.334, .705), (.352, .694), (.370, .705), (.373, .80), (.331, .80)],
            [(.618, .668), (.630, .682), (.644, .668), (.640, .70), (.638, .76), (.612, .80), (.606, .75), (.616, .70)],
        ],
        "warm": [[(.078, .62), (.16, .50), (.24, .51), (.33, .61), (.33, .72), (.078, .71)], [(.585, .64), (.66, .64), (.66, .80), (.585, .80)]],
        "planet": (.803, .609, .0475, .110, -21.0, .020),
        "isle": (.8895, .753, .016, .030),
        "beacon": (.889, .712, .006, .018),
        "no_gold": [[(.262, .665), (.318, .665), (.330, .83), (.300, .83), (.298, .80), (.272, .82)], [(.165, .66), (.265, .70), (.262, .86), (.165, .86)], [(.318, .67), (.383, .67), (.383, .855), (.318, .855)]],
        "comet": [(.0, .02), (.13, .0), (.385, .305), (.375, .325), (.10, .245), (.0, .13)],
        "plaza": (.281, .845, .235, .118),
        "glow": (.50, .74), "glow_gain": 1.0, "sea_top": .80, "sea_x": .60,
        "outputs": [("hero-b612-desktop-1200.webp", 1200, 84), ("hero-b612-desktop.webp", 1776, 84), ("hero-b612-desktop-2x.webp", 2688, 82)],
        "mask_width": 1000,
    },
    "mobile": {
        "src": "Gemini_Generated_Image_09c8ad6b9422c7d3.jpeg",
        "land": [(0, .724), (.04, .712), (.09, .715), (.16, .722), (.30, .722), (.48, .716), (.56, .720), (.62, .724),
                 (.665, .737), (.71, .752), (.79, .762), (.84, .768), (.858, .800), (.885, .838), (.93, .858), (.985, 1), (0, 1)],
        "things": [
            [(.150, .592), (.236, .598), (.270, .705), (.185, .70)],
            [(.275, .668), (.365, .660), (.350, .71), (.28, .71)],
            [(.045, .672), (.075, .664), (.115, .682), (.165, .672), (.165, .690), (.115, .694), (.075, .680)],
            [(.400, .708), (.424, .701), (.448, .708), (.453, .79), (.396, .79)],
            [(.748, .690), (.764, .700), (.781, .690), (.778, .72), (.770, .78), (.735, .80), (.728, .76), (.744, .72)],
        ],
        "warm": [[(.02, .64), (.13, .575), (.25, .585), (.38, .645), (.38, .72), (.02, .72)], [(.70, .675), (.80, .675), (.80, .80), (.70, .80)]],
        "planet": (.7785, .540, .0745, .168, -19.0, .032),
        "isle": (.884, .648, .025, .019),
        "beacon": (.884, .618, .010, .012),
        "no_gold": [[(.300, .68), (.375, .68), (.392, .80), (.350, .80), (.345, .775), (.310, .79)], [(.16, .69), (.30, .70), (.27, .82), (.16, .82)], [(.375, .69), (.468, .69), (.468, .842), (.375, .842)]],
        "comet": [(.0, .05), (.11, .04), (.41, .245), (.395, .257), (.10, .195), (.0, .14)],
        "plaza": (.310, .799, .335, .076),
        "glow": (.55, .73), "glow_gain": 1.7, "sea_top": .80, "sea_x": .70,
        "outputs": [("hero-b612-mobile.webp", 864, 84), ("hero-b612-mobile-2x.webp", 1728, 82)],
        "mask_width": 640,
    },
}

ROSE, VIOLET, TEAL = np.array([1.0, .40, .66]), np.array([.56, .38, 1.0]), np.array([.20, .78, .92])
PEACH, BLUE = np.array([1.0, .70, .52]), np.array([.30, .50, 1.0])


def smooth(a, b, x):
    k = np.clip((x - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def fractal(shape, beta, seed, stretch=(1, 1)):
    """频域分形噪声，拉平成 0~1 的均匀分布；beta 越大云团越大越柔。"""
    rng = np.random.default_rng(seed)
    h, w = shape
    fy, fx = np.fft.fftfreq(h)[:, None] * h * stretch[1], np.fft.rfftfreq(w)[None] * w * stretch[0]
    f = np.hypot(fx * h / w, fy)
    f[0, 0] = 1
    spec = np.fft.rfft2(rng.standard_normal(shape)) / np.maximum(f, 1.5) ** (beta / 2)
    n = np.fft.irfft2(spec, s=shape)
    n = (n - n.mean()) / n.std()
    return 1 / (1 + np.exp(-1.7 * n))


def warp(field, dx, dy):
    h, w = field.shape
    yy, xx = np.mgrid[0:h, 0:w]
    return ndi.map_coordinates(field, [yy + dy, xx + dx], order=1, mode="reflect")


def draw(shape, polys, ss=2):
    h, w = shape
    im = Image.new("L", (w * ss, h * ss))
    d = ImageDraw.Draw(im)
    for p in polys:
        d.polygon([(x * w * ss, y * h * ss) for x, y in p], fill=255)
    return np.asarray(im.resize((w, h), Image.BOX), dtype=np.float32) / 255


def ellipse(shape, cx, cy, rx, ry, deg=0.0):
    """归一化半径场（1 = 椭圆边缘）；rx、ry 都以画面宽 / 高的比例给出。"""
    h, w = shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    x, y = xx - cx * w, yy - cy * h
    a = np.deg2rad(deg)
    u, v = x * np.cos(a) + y * np.sin(a), -x * np.sin(a) + y * np.cos(a)
    return np.hypot(u / (rx * w), v / (ry * h))


def sky_mask(img, cfg):
    """先用粗轮廓定下「一定是天空 / 一定是前景」，中间窄带沿画面里的真实边缘用分水岭切开。"""
    h, w = img.shape[:2]
    shape = (h, w)
    rough = draw(shape, [cfg["land"]] + cfg["things"]) > .5
    px = w / 1000
    grow = lambda m, r: ndi.distance_transform_edt(~m) <= r * px
    shrink = lambda m, r: ndi.distance_transform_edt(m) > r * px
    cx, cy, r, ring, deg, thin = cfg["planet"]
    disc = ellipse(shape, cx, cy, r, r * w / h)
    halo = ellipse(shape, cx, cy, ring, thin * w / h, deg)
    solid = (disc < .93) | ((halo < .97) & (halo > .80))
    ix, iy, irx, iry = cfg["isle"]
    isle = ellipse(shape, ix, iy, irx, iry)
    solid |= isle < .8
    maybe = (disc < 1.08) | (halo < 1.12) | (isle < 1.35) | (ellipse(shape, *cfg["beacon"]) < 1.5)
    near = grow(draw(shape, cfg["warm"]) > .5, 0)
    soft = np.stack([ndi.gaussian_filter(img[..., c], .7) for c in range(3)], -1)
    warm = near & (soft[..., 0] > soft[..., 2] + .015)
    warm = ndi.binary_closing(ndi.binary_opening(warm), iterations=2)
    # 椅背和扶手之间露出来的一小块天空：明显偏蓝的就还给天空
    hole = near & ~(draw(shape, [cfg["land"]]) > .5) & (soft[..., 2] > soft[..., 0] + .11) & (soft[..., 2] > .22)
    hole = ndi.binary_opening(hole, iterations=3)
    fore = (shrink(rough, 9) | solid | warm) & ~hole
    sky = ~(grow(rough, 9) | maybe | grow(warm, 3))
    markers = np.zeros(shape, np.int32)
    markers[sky], markers[fore] = 1, 2
    grad = sum(np.hypot(ndi.sobel(soft[..., c], 0), ndi.sobel(soft[..., c], 1)) for c in range(3))
    grad = np.clip(grad / np.percentile(grad, 99.5), 0, 1)
    seg = ndi.watershed_ift((grad * 65535).astype(np.uint16), markers, structure=np.ones((3, 3)))
    fg = (ndi.binary_opening(seg == 2, iterations=1) | fore) & ~hole
    return 1 - ndi.gaussian_filter(fg.astype(np.float32), .9 * px)


def screen(base, light):
    return 1 - (1 - base) * (1 - np.clip(light, 0, 1))


def enrich(img, sky, cfg, seed=612):
    """在天空里叠加新的光。全部用滤色，原画的笔触还在。"""
    h, w = sky.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    x, y = xx / w, yy / h
    lum = img @ np.array([.299, .587, .114], np.float32)
    room = 1 - smooth(.22, .62, ndi.gaussian_filter(lum, w / 160))  # 原画已经亮的地方少加

    swirl = w * .055
    wx, wy = fractal((h, w), 3.4, seed) - .5, fractal((h, w), 3.4, seed + 1) - .5
    cloud = warp(fractal((h, w), 3.25, seed + 2), wx * swirl * 2.4, wy * swirl * 2.4)
    veil = warp(fractal((h, w), 3.5, seed + 3), -wy * swirl * 3, wx * swirl * 3)
    hue = fractal((h, w), 3.6, seed + 4)
    wisps = smooth(.50, 1.0, cloud) * smooth(.22, .80, veil)

    tint = ROSE * smooth(.42, .72, hue)[..., None] + VIOLET * (1 - np.abs(hue - .48) * 2.2).clip(0, 1)[..., None] + TEAL * (1 - smooth(.16, .40, hue))[..., None]
    light = tint * (wisps * room * .46)[..., None]
    light += VIOLET * (smooth(.2, .9, veil) * room * .07)[..., None]

    # 地平线霞光：从悬崖背后透出来，近处桃粉，往上转成玫红、紫
    gx, gy = cfg["glow"]
    d = np.hypot((x - gx) * .95, (y - gy) * 2.1)
    up = np.clip(gy + .06 - y, 0, 1)
    glow = np.exp(-(d / .33) ** 2) * (.72 + .28 * veil) * cfg["glow_gain"]
    light += PEACH * (glow * np.exp(-(up / .07) ** 2) * .46)[..., None]
    light += ROSE * (glow * np.exp(-(up / .15) ** 2) * .27)[..., None]
    light += VIOLET * (np.exp(-(d / .50) ** 2) * .12)[..., None]

    # 悬崖下的发光云海：几层越近越大的云，顶边被霞光照亮
    sx, top = cfg["sea_x"], cfg["sea_top"]
    side = smooth(sx - .06, sx + .16, x)
    for i, (off, size, gain) in enumerate(((-.040, .030, .26), (.035, .042, .30), (.110, .055, .34))):
        puff = warp(fractal((h, w), 3.1, seed + 20 + i, (1, 1.6)), wx * swirl, wy * swirl * .5)
        edge = top + off - (puff - .5) * size * 3.2 - (x - sx) * .10
        body = smooth(-.006, .035, y - edge)
        rim = np.exp(-((y - edge - .012) / .020) ** 2)
        shade = np.exp(-np.clip(y - edge, 0, 1) / .11)
        col = ROSE * (.22 + .34 * puff)[..., None] + VIOLET * .52 + BLUE * .30
        light += col * (body * shade * (.45 + .55 * puff) * side * gain)[..., None]
        light += (PEACH * .7 + ROSE * .4) * (rim * (.3 + .7 * puff) * side * gain * .72)[..., None]
    # 画面左缘的低空也补一缕，和右侧呼应
    left = (1 - smooth(.0, .20, x)) * np.exp(-((y - .66) / .10) ** 2)
    light += (ROSE * .45 + VIOLET * .5) * (left * (.35 + .65 * cloud) * .42)[..., None]

    out = screen(img, light * sky[..., None])
    return out


def add_stars(img, sky, cfg, seed=99):
    rng = np.random.default_rng(seed)
    h, w = sky.shape
    layer = np.zeros((h, w, 3), np.float32)
    k = w / 2688 if w > h else w / 1728
    colors = np.array([[1, .97, .9], [.82, .90, 1], [1, .82, .90], [1, .90, .70], [.86, .80, 1]], np.float32)
    n = int(1500 * (w * h) / (2688 * 1512))
    for _ in range(n):
        x, y = rng.random(), rng.random() ** 1.25 * .82
        px, py = int(x * w), int(y * h)
        if sky[py, px] < .98:
            continue
        r = (.65 + rng.pareto(3.2) * .75) * k
        r = min(r, 3.4 * k)
        s = int(np.ceil(r * 4)) + 1
        if px < s or py < s or px >= w - s or py >= h - s:
            continue
        gy, gx = np.mgrid[-s:s + 1, -s:s + 1]
        d2 = gx * gx + gy * gy
        spot = np.exp(-d2 / (2 * r * r)) * rng.uniform(.35, 1)
        layer[py - s:py + s + 1, px - s:px + s + 1] += spot[..., None] * colors[rng.integers(5)]
    return screen(img, layer * sky[..., None])


def dream(img, sky):
    """柔光：亮部向四周晕开，再略提鲜艳度。前景只吃一点点，轮廓保持清楚。"""
    w = img.shape[1]
    lum = img.max(-1, keepdims=True)
    bright = img * smooth(.38, .95, lum)
    bloom = sum(g * np.stack([ndi.gaussian_filter(bright[..., c], w * s) for c in range(3)], -1)
                for s, g in ((.0035, .26), (.012, .26), (.035, .18)))
    img = screen(img, bloom * (.30 + .70 * sky[..., None]))
    gray = (img @ np.array([.299, .587, .114], np.float32))[..., None]
    sat = img.max(-1, keepdims=True) - img.min(-1, keepdims=True)
    return np.clip(gray + (img - gray) * (1 + .20 * (1 - sat)), 0, 1)


def scene_mask(img, sky, cfg):
    h, w = sky.shape
    comet = draw((h, w), [cfg["comet"]])
    comet = ndi.gaussian_filter(comet, w * .012) * smooth(.10, .5, ndi.gaussian_filter(img.max(-1), w * .003)) * sky
    r, g, b = img[..., 0], img[..., 1], img[..., 2]
    plaza = 1 - smooth(.94, 1.0, ellipse((h, w), *cfg["plaza"]))
    fine = r - ndi.gaussian_filter(r, w * .006)
    gold = smooth(.05, .22, fine) * smooth(.04, .16, r - b) * plaza * (1 - sky)
    for p in cfg["no_gold"]:  # 围巾、椅腿、玫瑰罩上的金色不算
        gold *= 1 - ndi.gaussian_filter(draw((h, w), [p]), w * .004)
    return np.stack([sky, comet, np.clip(gold * 1.3, 0, 1)], -1)


def to_image(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))


def main():
    for kind in sys.argv[1:] or SCENES:
        cfg = SCENES[kind]
        src = Image.open(SRC / cfg["src"]).convert("RGB")
        img = np.asarray(src, np.float32) / 255
        half = (src.width // 2, src.height // 2)
        small = np.asarray(src.resize(half, Image.LANCZOS), np.float32) / 255
        sky_s = sky_mask(small, cfg).astype(np.float32)
        # 大面积的云和光在半尺寸上算，再把「增加的光」放大叠回原尺寸，笔触不损失
        lit = enrich(small, sky_s, cfg)
        gain = 1 - (1 - lit) / np.maximum(1 - small, 1 / 255)
        gain = np.stack([np.asarray(Image.fromarray(gain[..., c].astype(np.float32)).resize(src.size, Image.BICUBIC)) for c in range(3)], -1)
        sky = np.asarray(Image.fromarray(sky_s).resize(src.size, Image.BICUBIC)).clip(0, 1)
        out = screen(img, gain)
        out = add_stars(out, sky, cfg)
        out = to_image(dream(out.astype(np.float32), sky))
        for name, width, q in cfg["outputs"]:
            im = out if width == out.width else out.resize((width, round(out.height * width / out.width)), Image.LANCZOS)
            im.save(OUT / name, "WEBP", quality=q, method=6)
            print(f"{name:32s} {im.width}x{im.height} {(OUT / name).stat().st_size // 1024} KB")
        mw = cfg["mask_width"]
        mask = to_image(scene_mask(small, sky_s, cfg)).resize((mw, round(mw * src.height / src.width)), Image.LANCZOS)
        dest = OUT / f"hero-b612-{kind}-sky.webp"
        mask.save(dest, "WEBP", quality=80, method=6)
        print(f"{dest.name:32s} {mask.width}x{mask.height} {dest.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
