"""星空页（/b612/）的分享图：1200×630，星空插画 + 站名，版式与海边的 qiyu-share.jpg 一致。

用法：python scripts/make-b612-share.py
换了星空插画后重新运行一次。需要 Pillow，以及本机的 design/fonts/SmileySans-Oblique.ttf（不进入仓库）。
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'site' / 'assets' / 'hero' / 'hero-b612-desktop-2x.webp'
FONT = ROOT / 'design' / 'fonts' / 'SmileySans-Oblique.ttf'
OUTPUT = ROOT / 'site' / 'assets' / 'share' / 'qiyu-b612-share.jpg'
W, H = 1200, 630


def spaced(draw, text, font, spacing):
    """逐字排布（带字距），返回每个字的横坐标和总宽。"""
    xs, x = [], 0
    for ch in text:
        xs.append(x)
        x += draw.textlength(ch, font=font) + spacing
    return xs, x - spacing


def main():
    art = Image.open(SOURCE).convert('RGB')
    scale = W / art.width
    art = art.resize((W, round(art.height * scale)), Image.LANCZOS)
    top = round((art.height - H) * 0.5)
    img = art.crop((0, top, W, top + H))

    lines = [
        ('QIYU的星空小世界', ImageFont.truetype(str(FONT), 100), 6, 122, (255, 244, 214)),
        ('保持热爱，奔赴星海。', ImageFont.truetype(str(FONT), 40), 7, 240, (232, 238, 255)),
    ]
    text = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(text)
    shade = Image.new('L', (W, H), 0)
    shade_draw = ImageDraw.Draw(shade)
    for content, font, spacing, y, color in lines:
        xs, width = spaced(draw, content, font, spacing)
        left = (W - width) / 2
        for ch, x in zip(content, xs):
            draw.text((left + x, y), ch, font=font, fill=color)
            shade_draw.text((left + x, y), ch, font=font, fill=255, stroke_width=6, stroke_fill=255)
    # 字后面垫一层柔和的深蓝，压住银河的亮部
    shade = shade.filter(ImageFilter.GaussianBlur(16)).point(lambda v: min(200, round(v * 1.1)))
    img.paste((9, 14, 34), (0, 0), shade)
    img.paste(text, (0, 0), text)
    img.save(OUTPUT, quality=88, optimize=True, progressive=True)
    print(f'{OUTPUT.relative_to(ROOT)}：{OUTPUT.stat().st_size / 1024:.0f} KB')


if __name__ == '__main__':
    main()
