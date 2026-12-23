"""B-612 星空小世界 V2：从 art-resources/b612-v2 导出桌面（16:9）与手机（3:4）全套响应式 WebP。

桌面母版原生 2720×1530，手机母版原生 1728×2304，均直接无损级导出/下采样（零插值放大）。
用法：python scripts/prepare-b612-v2.py   （需要 Pillow）
"""
from pathlib import Path
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "art-resources/b612-v2"
OUT = ROOT / "site/assets/hero"

DESKTOP_SRC = "Gemini_Generated_Image_922526b115edccfd.jpeg"
MOBILE_SRC = "Gemini_Generated_Image_0fb9a822cd840754.jpeg"


def downscale_crisp(im: Image.Image, size: tuple[int, int], percent: int = 20) -> Image.Image:
    out = im.resize(size, Image.LANCZOS)
    if percent > 0:
        y, cb, cr = out.convert("YCbCr").split()
        y = y.filter(ImageFilter.UnsharpMask(radius=0.6, percent=percent, threshold=2))
        out = Image.merge("YCbCr", (y, cb, cr)).convert("RGB")
    return out


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    desk = Image.open(SRC / DESKTOP_SRC).convert("RGB")
    mob = Image.open(SRC / MOBILE_SRC).convert("RGB")
    assert desk.size == (2720, 1530), f"unexpected desktop size: {desk.size}"
    assert mob.size == (1728, 2304), f"unexpected mobile size: {mob.size}"

    outputs = [
        ("hero-b612-desktop-1200.webp", downscale_crisp(desk, (1200, 675), 20), 86),
        ("hero-b612-desktop.webp", downscale_crisp(desk, (1776, 999), 20), 86),
        ("hero-b612-desktop-2x.webp", downscale_crisp(desk, (2688, 1512), 10), 85),
        ("hero-b612-mobile.webp", downscale_crisp(mob, (864, 1152), 20), 86),
        ("hero-b612-mobile-2x.webp", mob, 85),
    ]
    for fname, im, q in outputs:
        dest = OUT / fname
        im.save(dest, "WEBP", quality=q, method=6)
        print(f"{fname:32s} {im.size[0]:4d}x{im.size[1]:<4d} {dest.stat().st_size // 1024:4d} KB")


if __name__ == "__main__":
    main()
