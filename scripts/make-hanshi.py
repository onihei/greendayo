#!/usr/bin/env python3
"""習字の半紙の絵を作る。使い方: uv run --with numpy --with pillow scripts/make-hanshi.py public/tex/hanshi.webp

243x334mm を 2px/mm で、しわと折り目のちがう 5 枚を横に並べる。紙の繊維、うすい波うち (横からの光で陰影にする)、
割りつけのために折った跡。
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 486, 668
rng = np.random.default_rng(20261229)


def noise(wx, wy):
    """波長 wx, wy (px) のなめらかなゆらぎ"""
    g = rng.normal(size=(int(H / wy) + 3, int(W / wx) + 3))
    im = Image.fromarray(((g - g.min()) / np.ptp(g) * 65535).astype(np.uint16).astype(np.int32), "I").convert("F")
    a = np.asarray(im.resize((W, H), Image.BICUBIC), dtype=float)
    return (a - a.mean()) / a.std()


def fibers():
    fib = Image.new("L", (W * 2, H * 2), 128)
    d = ImageDraw.Draw(fib)
    for _ in range(2600):
        x, y, a, l = rng.uniform(0, W * 2), rng.uniform(0, H * 2), rng.normal(0.4, 0.9), rng.uniform(14, 70)
        k, p = rng.normal(0, 0.02), []
        for _ in range(8):
            p.append((x, y))
            x += np.cos(a) * l / 8
            y += np.sin(a) * l / 8
            a += k * l / 8
        d.line(p, fill=int(128 + rng.choice([-1, 1]) * rng.uniform(5, 20)), width=1)
    return np.asarray(fib.filter(ImageFilter.GaussianBlur(0.8)).resize((W, H), Image.LANCZOS), dtype=float) / 128 - 1


def crease(n, at):
    t = np.arange(n) - at * n
    return -0.034 * np.exp(-((t + 0.8) / 1.0) ** 2) + 0.022 * np.exp(-((t - 1.2) / 1.4) ** 2) - 0.012 * np.exp(-np.abs(t) / 9)


def sheet(long, mid, fine, power, cols, rows):
    """long, mid, fine = 波うちの大きさ、power = 影の濃さ、cols と rows = 折り目の位置"""
    # 墨を吸った紙は縦に長いしわになる
    h = 2.2 * noise(*long) + 1.0 * noise(*mid) + 0.32 * noise(*fine)
    gy, gx = np.gradient(h)
    shade = -(gx * 0.8 + gy * 0.6)
    shade = np.clip(shade / np.abs(shade).std(), -3, 3) * power
    v = 1 + shade + fibers() * 0.34 + rng.normal(size=(H, W)) * 0.0035
    for c in cols:
        v += crease(W, c)[None, :] * (0.75 + 0.25 * np.clip(noise(400, 90), -1, 1))
    for r in rows:
        v += crease(H, r)[:, None] * (0.75 + 0.25 * np.clip(noise(90, 400), -1, 1))
    return v


# 四つ折り / 六つ折り / 折らずに書いた紙 / 折りがずれた紙 / 縦だけ二つ折り
v = np.concatenate([
    sheet((150, 260), (60, 150), (26, 60), 0.0095, [0.503], [0.498]),
    sheet((110, 330), (48, 190), (20, 70), 0.0125, [0.496], [0.334, 0.668]),
    sheet((220, 200), (90, 110), (34, 44), 0.0080, [], []),
    sheet((130, 210), (52, 96), (22, 40), 0.0140, [0.528], [0.472]),
    sheet((170, 420), (70, 240), (24, 110), 0.0105, [0.489], []),
], 1)
rgb = np.stack([v * 247, v * 245, v * 237], -1)
Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(sys.argv[1], quality=92, method=6)
