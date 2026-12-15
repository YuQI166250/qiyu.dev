# 把海景插画放大成 2 倍高清版，给高清屏和手机用：Lanczos 放大，再只对亮度做两道锐化（轮廓 + 纸纹），颜色边缘不出光晕。
# 用法：python scripts/upscale-hero.py 原图.webp 输出.webp 质量
# 例：python scripts/upscale-hero.py site/assets/hero/hero-b612-desktop.webp site/assets/hero/hero-b612-desktop-2x.webp 84
import sys
from PIL import Image, ImageFilter
def upscale(im, factor=2, radius=1.6, percent=85, threshold=3, fine=40):
    up = im.resize((im.width * factor, im.height * factor), Image.LANCZOS)
    y, cb, cr = up.convert('YCbCr').split()
    # 只锐化亮度：颜色边缘不出彩色光晕；一大一小两道，先找回轮廓再提一点纸纹
    y = y.filter(ImageFilter.UnsharpMask(radius=radius, percent=percent, threshold=threshold))
    if fine: y = y.filter(ImageFilter.UnsharpMask(radius=0.7, percent=fine, threshold=2))
    return Image.merge('YCbCr', (y, cb, cr)).convert('RGB')
if __name__ == '__main__':
    src, dst, q = sys.argv[1], sys.argv[2], int(sys.argv[3])
    im = Image.open(src).convert('RGB')
    upscale(im).save(dst, 'WEBP', quality=q, method=6)
