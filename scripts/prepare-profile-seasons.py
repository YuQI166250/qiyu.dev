"""每页最下面署名条的四季背景：从首屏三张海景（白天、黄昏、夜晚，同一构图）裁出灯塔和小镇那一段，
按季节给树和屋顶换颜色，共 12 张。网页只下载当前季节、当前时间的那一张（season.js、styles.css）。

用法：python scripts/prepare-profile-seasons.py   （换首屏插画后重跑；需要 Pillow、numpy）
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
HERO = ROOT / 'site/assets/hero'
OUT = ROOT / 'site/assets/decor/seasons'
BOX = (956, 372, 2816, 672)  # 在 2816×1408 原画里的位置
SIZE = (1640, 264)
SOURCES = {'day': 'hero-seaside-desktop-2x.webp', 'dusk': 'hero-seaside-desktop-dusk-2x.webp', 'night': 'hero-seaside-desktop-night-2x.webp'}
# 雪、花在三种时间里的受光颜色
LIGHT = {'day': (1.0, 1.0, 1.0), 'dusk': (1.0, .84, .76), 'night': (.50, .58, .82)}


def load(name):
    return np.asarray(Image.open(HERO / SOURCES[name]).convert('RGB').crop(BOX).resize(SIZE, Image.LANCZOS)).astype(np.float32) / 255


def blur(mask, r):
    return np.asarray(Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(np.float32) / 255


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(seed, cell):
    """水彩那种一团一团的深浅"""
    w, h = SIZE
    g = np.random.default_rng(seed).random((h // cell + 2, w // cell + 2)) * 255
    return np.asarray(Image.fromarray(g.astype(np.uint8)).resize(SIZE, Image.BICUBIC)).astype(np.float32) / 255


def mix(a, b, m):
    return a * (1 - m[..., None]) + b * m[..., None]


def main():
    OUT.mkdir(exist_ok=True)
    day = load('day')
    r, g, b = day[..., 0], day[..., 1], day[..., 2]
    top, low = day.max(2), day.min(2)
    sat = (top - low) / np.maximum(top, 1e-3)
    # 蒙版只从白天那张算：树（偏黄绿）、屋顶（橙红）、岩石和墙（暖色），三种时间共用
    tree = blur(smooth(np.minimum(r, g) - b, .05, .17) * smooth(g - r, -.07, .01), .8)
    # 春天的花也开到颜色深一点的树丛上（柏树很暗，不算；天空和海没有这种绿）
    bush = blur(smooth(g - b, -.07, .0) * smooth(g - r, -.06, .02) * smooth(top, .22, .36) * smooth(.66 - top, 0, .1) * smooth(sat, .14, .24), 1)
    roof = blur(smooth(r - g, .16, .28) * smooth(r - b, .22, .36), .8)
    rock = blur(smooth(r - b, .04, .14), 1) * (1 - tree)
    land = blur(np.maximum.reduce([tree, roof, rock]), 2)
    clump, fine = noise(7, 15), noise(11, 5)

    for time in SOURCES:
        src = day if time == 'day' else load(time)
        light = np.array(LIGHT[time], np.float32)
        lum = (src @ np.array([.3, .59, .11], np.float32))[..., None]
        ref = {'day': .42, 'dusk': .36, 'night': .17}[time]
        shade = np.clip(lum / ref, .35, 1.7)
        out = {'summer': src}

        # 春：嫩绿里开一簇簇粉白的花
        fresh = np.clip(src * np.array([1.0, 1.06, .96]), 0, 1)
        pink = np.clip(np.array([1.0, .70, .80]) * light * (.66 + .36 * shade), 0, 1)
        out['spring'] = mix(mix(src, fresh, tree), pink, np.maximum(tree, bush) * smooth(clump * .6 + fine * .4, .30, .46) * .95)

        # 秋：金黄、橙、红，按团块变化
        gold, red = np.array([.90, .62, .17]), np.array([.78, .30, .15])
        leaf = gold + (red - gold) * smooth(clump, .35, .7)[..., None]
        out['autumn'] = mix(src, np.clip(leaf * light * (.34 + .62 * shade), 0, 1), tree * .9)

        # 冬：雪落在树、屋顶和岩石上，背光处透一点蓝
        snow = np.clip(np.array([.95, .97, 1.0]) * light * (.50 + .44 * np.clip(shade, .5, 1.25)), 0, 1)
        frost = np.clip(tree * (.58 + .5 * fine) + roof * .86 + rock * smooth(clump, .35, .6) * .55, 0, .95)
        cold = mix(src, np.clip(lum * .55 + src * .45 + np.array([.0, .015, .04]), 0, 1), np.full(tree.shape, .45, np.float32) + land * .2)
        out['winter'] = mix(cold, snow, frost)

        for season, art in out.items():
            im = Image.fromarray((np.clip(art, 0, 1) * 255).round().astype(np.uint8))
            im.save(OUT / f'{season}-{time}.webp', quality=80, method=6)
    print('12 张，共', round(sum(p.stat().st_size for p in OUT.glob('*.webp')) / 1024), 'KB；最大', round(max(p.stat().st_size for p in OUT.glob('*.webp')) / 1024), 'KB')


if __name__ == '__main__':
    main()
