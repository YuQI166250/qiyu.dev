"""无人小岛的夜海插画：把从没用过的白天礁石海岸（水彩原画）改成满月下的荧光海。

同时生成光的蒙版 island-night-*-glow.webp：R 浪花（会发光）、G 海面（月光和点触的涟漪）、B 星空。
用法：python scripts/prepare-island-night.py
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'art-resources/qiyu-dev-art-assets-v1/qiyu-dev-art-assets/originals'
OUT = ROOT / 'site/assets/hero'


def smooth(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, r):
    return np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(r)), dtype='float32') / 255


def ramp(l, stops):
    xs = [s[0] for s in stops]
    return np.stack([np.interp(l, xs, [s[1][c] / 255 for s in stops]) for c in range(3)], -1)


def polygon(points, w, h, soft):
    im = Image.new('L', (w, h))
    ImageDraw.Draw(im).polygon([(px * w, py * h) for px, py in points], fill=255)
    return np.asarray(im.filter(ImageFilter.GaussianBlur(soft)), dtype='float32') / 255


def paint(name, size, horizon, moon, ridge, town, tower, rocks, seed):
    img = Image.open(SRC / name).convert('RGB').resize(size, Image.LANCZOS)
    img = img.filter(ImageFilter.UnsharpMask(1.6, 45, 2))
    a = np.asarray(img, dtype='float32') / 255
    h, w = a.shape[:2]
    y, x = np.mgrid[0:h, 0:w].astype('float32')
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    lum = .3 * r + .59 * g + .11 * b
    mx, mn = a.max(-1), a.min(-1)
    sat = (mx - mn) / (mx + 1e-4)
    hz = horizon * h
    above = 1 - smooth(y, hz - 2, hz + 3)
    hills = polygon([(0, horizon)] + ridge + [(1, horizon)], w, h, w / 900) * above
    # 手描的山脊线有误差：靠近山脊又明显是云或天的像素还给天空
    edge = polygon([(0, horizon)] + [(px, py + .016) for px, py in ridge] + [(1, horizon)], w, h, w / 900) * above
    hills = np.clip(edge + (hills - edge) * (1 - blur(smooth(lum, .66, .8), w / 900)), 0, 1)
    sky = above * (1 - hills)
    # 海里的碎斑也会偏暖，先糊开再判断，只认成片的礁石和草木
    warm = smooth(blur(smooth(r - b, -.03, .1), w / 260), .34, .62) * (1 - sky)
    warm = np.maximum(warm, polygon(rocks, w, h, w / 300) * (1 - above))  # 背光的礁石偏蓝，单独圈出来
    land = np.clip(warm * (1 - above) + hills, 0, 1)
    sea = (1 - above) * (1 - warm)

    # 浪花：海面上又亮又不怎么带颜色的地方，越往远处越淡
    foam = smooth(lum, .7, .97) * (1 - smooth(sat, .2, .42)) * sea * smooth(y, hz + h * .03, hz + h * .12)
    teal = smooth(g - r, .2, .46) * smooth(lum, .42, .7) * sea * smooth(y, hz + h * .06, hz + h * .2)

    seac = ramp(lum, [(0, (2, 7, 22)), (.25, (5, 18, 46)), (.5, (8, 40, 82)), (.75, (16, 72, 118)), (1, (40, 118, 150))])
    skyc = ramp(lum, [(0, (5, 8, 28)), (.5, (9, 15, 50)), (.68, (16, 26, 74)), (.84, (44, 52, 112)), (1, (112, 112, 176))])
    landc = ramp(lum, [(0, (2, 4, 13)), (.35, (7, 14, 32)), (.65, (19, 32, 58)), (1, (52, 68, 104))])
    c = seac * sea[..., None] + skyc * sky[..., None] + landc * land[..., None]
    c = c * .9 + a * c * .3  # 留一点原画的颜色起伏
    fade = 1 - smooth(y, hz, hz + h * .09)  # 山脚往下慢慢过渡，海平线处不留接缝
    shore = np.maximum(hills, (1 - above) * warm * fade)
    c *= 1 - shore[..., None] * .34
    c *= 1 - polygon(town, w, h, w / 160)[..., None] * .6  # 无人岛上不该有人家，压成剪影
    lamp = np.hypot(x - tower[0] * w, (y - tower[1] * h))
    c += (np.exp(-lamp / (w * .012)) * hills)[..., None] * np.array([.05, .06, .09])
    # 天空越靠近海平线越亮一点，像月光下的薄雾
    c += (sky * smooth(y, hz * .35, hz))[..., None] * np.array([.05, .1, .2]) * .8
    c += (shore * smooth(y, hz * .7, hz) * (.25 + .75 * smooth(x / w, .2, .45)))[..., None] * np.array([.03, .07, .13]) * .7

    # 满月、月晕
    mxp, myp, mr = moon[0] * w, moon[1] * h, moon[2] * min(w, h)
    d = np.hypot(x - mxp, y - myp)
    halo = np.exp(-d / (mr * 1.1)) * .5 + np.exp(-d / (mr * 4.2)) * .3
    c += (halo * (1 - (1 - above) * .8))[..., None] * np.array([.58, .72, 1.0])
    rng = np.random.default_rng(seed)
    noise = lambda n: np.asarray(Image.fromarray((rng.random((n, n)) * 255).astype('uint8')).resize((w, h), Image.BICUBIC), dtype='float32') / 255
    side = int(mr * 2.4)
    layer = lambda n: np.asarray(Image.fromarray((rng.random((n, n)) * 255).astype('uint8')).resize((side, side), Image.BICUBIC), dtype='float32')
    small = Image.fromarray((layer(5) * .5 + layer(11) * .3 + layer(25) * .2).astype('uint8'))
    sea_marks = Image.new('L', (w, h), 255)
    sea_marks.paste(small, (int(mxp - mr * 1.2), int(myp - mr * 1.2)))
    marks = np.asarray(sea_marks, dtype='float32') / 255
    disc = 1 - smooth(d, mr * .97, mr * 1.02)
    face = (.84 + .16 * smooth(marks, .36, .62)) * (1 - .06 * smooth(d, mr * .6, mr))
    c = c * (1 - disc[..., None]) + disc[..., None] * (face[..., None] * np.array([1.06, 1.03, .95]))
    # 海面的月光路
    width = w * .03 + np.maximum(y - hz, 0) * .3
    path = np.exp(-((x - mxp) / width) ** 2) * sea * (1 - smooth(y, hz + h * .1, hz + h * .4))
    c += (path * smooth(lum, .26, .66))[..., None] * np.array([.52, .66, .8]) * .72

    # 荧光浪花：暗处深青、亮处发白，再加近、远两层晕
    near, wide = blur(foam, w / 300), blur(foam, w / 50)
    patch = .62 + .6 * smooth(noise(14), .25, .75)  # 有的浪亮、有的浪暗，不要一片平
    body = ramp(np.clip((lum - .66) / .34, 0, 1) ** 1.5, [(0, (6, 78, 116)), (.45, (22, 158, 184)), (.8, (88, 228, 226)), (1, (206, 255, 246))])
    f = (foam * .92)[..., None]
    c = c * (1 - f) + f * body * np.clip(patch, 0, 1.12)[..., None]
    c += (teal * patch)[..., None] * np.array([.0, .34, .4]) * .55
    c += (near * patch)[..., None] * np.array([.0, .3, .36]) * .42 + (wide * patch)[..., None] * np.array([.0, .26, .4]) * .5

    # 银河和星星：只在没有云的地方
    clear = sky * (1 - smooth(lum, .66, .84)) * (1 - np.exp(-d / (mr * 1.9)))
    band = np.exp(-(((x / w - .3) * .62 + (y / h - .12) * 1.25) / .11) ** 2) * (.5 + .7 * smooth(blur(noise(36), w / 70) * .6 + blur(noise(90), w / 200) * .4, .36, .66))
    c += (band * clear)[..., None] * np.array([.2, .2, .34]) * .62
    stars = np.zeros((h, w), 'float32')
    for _ in range(int(w * h / 1500)):
        sx, sy, k = int(rng.integers(12, w - 12)), int(rng.integers(12, int(hz * .9))), rng.random() ** 6
        rad = .55 + k * 1.5
        ry, rx = np.mgrid[-9:10, -9:10]
        dot = np.exp(-(rx ** 2 + ry ** 2) / (2 * rad ** 2)) * (.22 + .9 * k) + np.exp(-np.hypot(rx, ry) / 2.6) * .22 * k
        box = stars[sy - 9:sy + 10, sx - 9:sx + 10]
        np.maximum(box, dot, out=box)
    c += (np.clip(stars, 0, 1) * clear)[..., None] * np.array([.88, .93, 1.0])
    vig = np.clip(np.hypot((x / w - .5) * 1.1, (y / h - .46) * 1.15) * 1.5, 0, 1) ** 2.6
    c *= 1 - vig[..., None] * .4
    pic = Image.fromarray((np.clip(c, 0, 1) * 255).astype('uint8'))
    glow = Image.fromarray((np.stack([np.clip(foam * patch + teal * .5, 0, 1), sea, clear], -1) * 255).astype('uint8'))
    return pic, glow


if __name__ == '__main__':
    jobs = [
        ('sea-watercolor-desktop-original.png', 'desktop', (2676, 1506), .4585, (.63, .17, .042),
         [(0, .214), (.03, .224), (.07, .252), (.1, .272), (.146, .272), (.146, .244), (.153, .244), (.155, .274), (.175, .288), (.2, .28), (.235, .305), (.27, .322), (.31, .334), (.345, .356), (.4, .352), (.45, .366), (.5, .39), (.53, .417), (.6, .437), (.64, .424), (.68, .415), (.725, .442), (.8, .452), (.84, .434), (.875, .411), (.92, .427), (1, .414)],
         [(.045, .3), (.2, .3), (.215, .4), (.04, .4)], (.1495, .262), [(0, .455), (.125, .455), (.168, .5), (.17, .532), (.03, .545), (0, .56)], [(2676, 80), (1600, 82)]),
        ('sea-watercolor-mobile-original.png', 'mobile', (1254, 2228), .4845, (.64, .15, .058),
         [(0, .33), (.06, .335), (.12, .35), (.19, .366), (.2, .35), (.23, .35), (.235, .375), (.3, .378), (.4, .402), (.5, .425), (.6, .44), (.7, .455), (.78, .464), (.86, .45), (.92, .445), (1, .451)],
         [(0, .37), (.24, .37), (.3, .43), (0, .43)], (.214, .36), [(0, .48), (.2, .48), (.23, .492), (.1, .505), (0, .51)], [(1254, 80), (760, 82)]),
    ]
    for src, kind, size, hz, moon, ridge, town, tower, rocks, outs in jobs:
        pic, glow = paint(src, size, hz, moon, ridge, town, tower, rocks, 612)
        for i, (width, q) in enumerate(outs):
            file = OUT / f'island-night-{kind}{"-2x" if i == 0 else ""}.webp'
            p = pic if width == size[0] else pic.resize((width, round(size[1] * width / size[0])), Image.LANCZOS)
            p.save(file, quality=q, method=6)
            print(file.name, p.size, f'{file.stat().st_size / 1024:.0f} KB')
        g = glow.resize((size[0] // 4, size[1] // 4), Image.LANCZOS)
        file = OUT / f'island-night-{kind}-glow.webp'
        g.save(file, quality=80, method=6)
        print(file.name, g.size, f'{file.stat().st_size / 1024:.0f} KB')
