"""B-612 星空页首屏以下用的手绘素材，都从首屏 V5 插画的天空里取，上下才是同一幅画。

  b612-nebula.webp / b612-nebula-1024.webp  背景星云贴图（去掉星点、星座线和流星，边长是 2 的幂，给 WebGL 镜像平铺）
  b612-passport.webp                        护照卡底图：银河和带环行星

用法：python scripts/prepare-b612-nebula.py   （需要 Pillow、numpy、scipy；换了首屏插画后重跑）
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

HERO = Path(__file__).resolve().parent.parent / "site/assets/hero"
art = Image.open(HERO / "hero-b612-desktop-2x.webp").convert("RGB")
W, H = art.size


def crop(x0, y0, x1, y1):
    return art.crop((round(x0 * W), round(y0 * H), round(x1 * W), round(y1 * H)))


# 天空里没有前景、彗星和行星的一块
sky = np.asarray(crop(.392, 0, 1, .505), dtype=np.float32) / 255
lum = sky.mean(axis=2)
# 细小的亮东西（星点、星座线、流星）：比周围开运算后的底子亮很多
base = ndi.grey_opening(lum, size=(13, 13))
spots = np.clip((ndi.gaussian_filter(lum - base, 1.0) - .07) / .09, 0, 1)
spots = np.clip(ndi.gaussian_filter(ndi.grey_dilation(spots, size=(9, 9)), 2.5), 0, 1)[..., None]
clean = np.stack([ndi.median_filter(ndi.grey_opening(sky[..., c], size=(15, 15)), size=9) for c in range(3)], axis=2)
clean = ndi.gaussian_filter(clean, (2, 2, 0))
out = sky * (1 - spots) + clean * spots
img = Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8))
img.resize((2048, 1024), Image.LANCZOS).save(HERO / "b612-nebula.webp", quality=74, method=6)
img.resize((1024, 512), Image.LANCZOS).save(HERO / "b612-nebula-1024.webp", quality=74, method=6)

crop(.40, .262, 1, .655).resize((1600, round(1600 * (.393 * H) / (.60 * W))), Image.LANCZOS).save(HERO / "b612-passport.webp", quality=80, method=6)
for f in ("b612-nebula.webp", "b612-nebula-1024.webp", "b612-passport.webp"):
    print(f, Image.open(HERO / f).size, (HERO / f).stat().st_size // 1024, "KB")
