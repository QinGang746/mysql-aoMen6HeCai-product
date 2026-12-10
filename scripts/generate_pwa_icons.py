# -*- coding: utf-8 -*-
"""生成数据看板 PWA 图标。
用法：python scripts/generate_pwa_icons.py
输出：public/icons/icon-192.png、icon-512.png、maskable-512.png、apple-touch-icon.png、favicon-32.png、public/favicon.ico
图标源图：scripts/icon-source.png（1024×1024）。当前素材为 Ant Design Icons「trophy」
（@ant-design/icons-svg，MIT License）在品牌蓝渐变底上渲染；源图不存在时回退到下方纯 PIL 绘制。
原生 App 图标源图在独立工程：mysql-aoMen6HeCai-product-app/assets/logo.png
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
SOURCE = ROOT / "scripts" / "icon-source.png"
SIZE = 1024


def lerp(a: int, b: int, t: float) -> int:
    return round(a + (b - a) * t)


def gradient(size: int) -> Image.Image:
    img = Image.new("RGB", (size, size))
    px = img.load()
    top = (79, 127, 192)     # #4f7fc0
    bottom = (47, 95, 168)   # #2f5fa8
    for y in range(size):
        t = y / max(1, size - 1)
        c = (lerp(top[0], bottom[0], t), lerp(top[1], bottom[1], t), lerp(top[2], bottom[2], t))
        for x in range(size):
            px[x, y] = c
    return img


def build() -> Image.Image:
    # 优先使用 scripts/icon-source.png（当前为 Ant Design Icons「trophy」渲染图）
    if SOURCE.exists():
        img = Image.open(SOURCE).convert("RGBA")
        if img.size != (SIZE, SIZE):
            img = img.resize((SIZE, SIZE), Image.LANCZOS)
        return img

    # 源图缺失时的兜底：纯 PIL 绘制旧图标
    img = gradient(SIZE).convert("RGBA")

    # 背景装饰光斑：先画到透明层再合成，避免超出 alpha 通道变成纯白块
    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((620, -220, 1220, 380), fill=(255, 255, 255, 26))
    gd.ellipse((-260, 640, 300, 1200), fill=(255, 255, 255, 18))
    img = Image.alpha_composite(img, glow)

    d = ImageDraw.Draw(img, "RGBA")

    # 白色圆角卡片
    card = (222, 222, 802, 802)
    d.rounded_rectangle(card, radius=112, fill=(255, 255, 255, 245))

    # 柱状图
    base = 716
    bars = [
        (350, 492, 424, base, (125, 180, 232, 255)),
        (475, 404, 549, base, (79, 127, 192, 255)),
        (600, 452, 674, base, (47, 95, 168, 255)),
    ]
    for x1, y1, x2, y2, color in bars:
        d.rounded_rectangle((x1, y1, x2, y2), radius=26, fill=color)

    # 红色开奖球
    d.ellipse((648, 286, 764, 402), fill=(224, 90, 90, 255))
    d.ellipse((676, 310, 716, 350), fill=(255, 255, 255, 145))

    # 底部短线，增加视觉平衡
    d.rounded_rectangle((350, 748, 674, 764), radius=8, fill=(220, 229, 241, 255))
    return img


def main() -> None:
    base = build()
    sizes = {
        "icon-192.png": 192,
        "icon-512.png": 512,
        "maskable-512.png": 512,
        "apple-touch-icon.png": 180,
        "favicon-32.png": 32,
    }
    for name, size in sizes.items():
        base.resize((size, size), Image.LANCZOS).save(OUT / name, optimize=True)
    base.resize((64, 64), Image.LANCZOS).save(
        ROOT / "public" / "favicon.ico",
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64)],
    )
    print("generated:", ", ".join(sizes), "public/favicon.ico")


if __name__ == "__main__":
    main()
