#!/usr/bin/env python3
"""コルク・机・木枠の地を、つなぎ目の出ないタイルにする。粉受けに立てかける写真 2 枚も、ここで 1 枚に並べる。

使い方: uv run --with numpy --with pillow --with scipy scripts/make-tex.py 元の画像のフォルダ public/tex

元の画像は OpenAI の画像生成 (gpt-image-2.6-sunburst、2048x2048)。頼んだ言葉は docs/assets.md。
くり返しが目に付かないように、大きな明るさのむらと、目立つ粒を消してから切る。
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d


def load(path):
    return np.asarray(Image.open(path).convert("RGB"), dtype=np.float32) / 255


def flat(a, sigma, keep=0.0):
    """大きなむらを消す。keep = 残す割合"""
    low = np.stack([gaussian_filter(a[..., c], sigma, mode="reflect") for c in range(3)], -1)
    mean = a.mean((0, 1))
    return a / np.maximum(low, 1e-3) * (mean + (low - mean) * keep)


def cut(e):
    """上から下へ、いちばん差の小さい線をたどる"""
    h, w = e.shape
    cost, back = e.copy(), np.zeros((h, w), int)
    for y in range(1, h):
        prev = cost[y - 1]
        near = np.stack([np.r_[np.inf, prev[:-1]], prev, np.r_[prev[1:], np.inf]])
        k = near.argmin(0)
        back[y] = k - 1
        cost[y] += near[k, np.arange(w)]
    x, path = int(cost[-1].argmin()), np.zeros(h, int)
    for y in range(h - 1, -1, -1):
        path[y] = x
        x = min(w - 1, max(0, x + back[y, x]))
    return path


def wrap(a, n, ov, soft, prev=None):
    """横に n px でくり返せるようにする。ov px 重ね、差の小さい線で切ってつなぐ。prev = 左どなりに来る絵 (無ければ自分)"""
    left, right = a[:, :ov], (a if prev is None else prev)[:, n:n + ov]
    e = gaussian_filter1d(((left - right) ** 2).sum(-1), 2, axis=0)
    path = cut(e)
    m = 1 / (1 + np.exp(-(np.arange(ov)[None, :] - path[:, None]) / soft))
    # はしでは、必ずどちらかだけにする
    ramp = np.clip(np.arange(ov) / 8, 0, 1) * 1.0
    m = m * ramp + 0 * (1 - ramp)
    m = np.where(np.arange(ov) > ov - 9, 1 - (1 - m) * np.clip((ov - 1 - np.arange(ov)) / 8, 0, 1), m)[..., None]
    out = a[:, :n].copy()
    out[:, :ov] = left * m + right * (1 - m)
    return out


def tile(a, w, h, ov, soft):
    a = wrap(a, w, ov, soft)
    return wrap(a.transpose(1, 0, 2), h, ov, soft).transpose(1, 0, 2)


def chain(parts, w, h, ov, soft):
    """絵を横につないで、くり返しの幅を (絵の数) x w に広げる"""
    a = np.concatenate([wrap(p, w, ov, soft, parts[i - 1]) for i, p in enumerate(parts)], 1)
    return wrap(a.transpose(1, 0, 2), h, ov, soft).transpose(1, 0, 2)


def tone(a, mean, sat, con):
    """平均の色、あざやかさ、粒の濃さをそろえる"""
    a = a - a.mean((0, 1))
    y = a @ np.array([0.3, 0.59, 0.11], np.float32)
    return np.array(mean, np.float32) / 255 + (y[..., None] + (a - y[..., None]) * sat) * con


def save(a, path, size, q):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).resize(size, Image.LANCZOS)
    im.save(path, quality=q, method=6)
    print(path.name, im.size, path.stat().st_size // 1024, "KB")


src, out = Path(sys.argv[1]), Path(sys.argv[2])

cork = tile(flat(load(src / "c2_a.png"), 46), 1792, 1792, 240, 1.4)
save(tone(cork, (203, 157, 109), 0.72, 0.82), out / "cork.webp", (1152, 1152), 46)

desk = tile(flat(load(src / "d2_b.png"), 210, 0.25), 1792, 1792, 240, 5)
save(tone(desk, (224, 184, 132), 0.86, 1.0), out / "desk.webp", (1792, 1792), 50)

# 広い画面では、同じ傷が横に並んで見えないように、180 度まわした自分とつないで 2 倍の幅にする
worn = tone(flat(load(src / "d2_b.png"), 210, 0.25), (224, 184, 132), 0.86, 1.0)
save(chain([worn, worn[::-1, ::-1]], 1792, 1792, 240, 5), out / "desk-wide.webp", (3584, 1792), 50)

# 粉受けに立てかけた写真 (手前、うしろ)。紙の中の絵は縦横 1 : 1.234
shots = Image.new("RGB", (320, 198))
for i, f in enumerate(("snap_fuji2.png", "s_sakura.png")):
    im = Image.open(src / f).convert("RGB")
    w = min(im.width, int(im.height * 160 / 198))
    h = w * 198 // 160
    x, y = (im.width - w) // 2, (im.height - h) // 2
    shots.paste(im.crop((x, y, x + w, y + h)).resize((160, 198), Image.LANCZOS), (160 * i, 0))
shots.save(out / "snaps.webp", quality=76, method=6)
print("snaps.webp", shots.size, (out / "snaps.webp").stat().st_size // 1024, "KB")

# 掲示板の木枠。黒板の枠と同じ、明るい茶の木。横と縦
rail = tile(flat(load(src / "d2_a.png"), 160, 0.5), 1792, 1792, 240, 5)[200:200 + 112]
rail = tone(rail, (190, 143, 87), 1.0, 1.5)
save(rail, out / "rail-h.webp", (1024, 64), 62)
save(np.rot90(rail), out / "rail-v.webp", (64, 1024), 62)
