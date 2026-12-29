#!/usr/bin/env python3
"""KanjiVG の書き順データを、黒板で使う小さなバイナリに詰め直す。

使い方: python3 -I scripts/build-strokes.py kanjivg.xml.gz kanjidic2.xml.gz public/strokes

- 座標は 109x109 のマスを 0.5 刻みの 1 バイトにする (誤差は字の大きさの 0.23%)
- よく使う 1024 字は頻度順、残りは文字コード順に 256 字ずつ分ける
- KANJIDIC2 は頻度の順番を決めるためだけに使い、中身は出力に入れない

形式 (リトルエンディアン):
  u16 字数, 字ごとに { u16 文字コード, u16 データの長さ }
  続けて字ごとのデータ: u8 画数, 画ごとに { u8 曲線の数, u8 終わり方, u8 x, u8 y, (u8 x6) * 曲線の数 }
  終わり方: 0=とめ 1=はらい 2=はね
"""
import gzip, json, pathlib, re, struct, sys

vg, dic, out = sys.argv[1], sys.argv[2], pathlib.Path(sys.argv[3])
out.mkdir(parents=True, exist_ok=True)
xml = gzip.open(vg, "rt", encoding="utf-8").read()

SWEEP = set("㇒㇏㇇㇀㇋㇢㇓㇝㇠㇜㇛")
HOOK = set("㇆㇚㇙㇟㇈㇉㇁㇂㇃㇖㇌㇊㇡")


def parse(d):
    """SVG のパスを絶対座標の三次ベジェにほどく"""
    tok = re.findall(r"[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?", d)
    i, x, y, cx, cy, cmd = 0, 0.0, 0.0, 0.0, 0.0, None
    start, segs = None, []

    def num():
        nonlocal i
        v = float(tok[i]); i += 1
        return v

    while i < len(tok):
        if tok[i].isalpha():
            cmd = tok[i]; i += 1
        rel = cmd.islower()
        ox, oy = (x, y) if rel else (0.0, 0.0)
        k = cmd.upper()
        if k == "M":
            x, y = ox + num(), oy + num()
            if start is None: start = (x, y)
            cx, cy = x, y
            cmd = "l" if rel else "L"
        elif k == "C":
            x1, y1, x2, y2 = ox + num(), oy + num(), ox + num(), oy + num()
            x, y = ox + num(), oy + num()
            segs.append((x1, y1, x2, y2, x, y)); cx, cy = x2, y2
        elif k == "S":
            x1, y1 = 2 * x - cx, 2 * y - cy
            x2, y2 = ox + num(), oy + num()
            x, y = ox + num(), oy + num()
            segs.append((x1, y1, x2, y2, x, y)); cx, cy = x2, y2
        elif k == "L":
            px, py = x, y
            x, y = ox + num(), oy + num()
            segs.append((px + (x - px) / 3, py + (y - py) / 3, px + (x - px) * 2 / 3, py + (y - py) * 2 / 3, x, y)); cx, cy = x, y
        else:
            raise ValueError(f"unknown command {cmd} in {d}")
    return start, segs


def q(v):
    return max(0, min(255, round(v * 2 + 12)))  # はみ出しに備えて 6 マスぶんずらす


def encode(body):
    strokes = bytearray(); n = 0
    for tag in re.findall(r"<path\b[^>]*>", body):
        d = re.search(r' d="([^"]+)"', tag).group(1)
        t = re.search(r'kvg:type="([^"]*)"', tag)
        t = t.group(1)[:1] if t else ""
        start, segs = parse(d)
        if not segs: continue
        style = 1 if t in SWEEP else 2 if t in HOOK else 0
        if len(segs) > 255: raise ValueError("too many curves")
        strokes += bytes([len(segs), style, q(start[0]), q(start[1])])
        for s in segs: strokes += bytes(q(v) for v in s)
        n += 1
    return bytes([n]) + bytes(strokes)


glyphs = {}
for cp, body in re.findall(r'<kanji id="kvg:kanji_([0-9a-f]+)">(.*?)</kanji>', xml, re.S):
    if int(cp, 16) <= 0xFFFF: glyphs[int(cp, 16)] = encode(body)  # 面01以降の数字はまず使われない

freq = {}
for ch in re.findall(r"<character>(.*?)</character>", gzip.open(dic, "rt", encoding="utf-8").read(), re.S):
    f = re.search(r"<freq>(\d+)</freq>", ch)
    g = re.search(r"<grade>(\d+)</grade>", ch)
    cp = ord(re.search(r"<literal>(.)</literal>", ch).group(1))
    if f: freq[cp] = int(f.group(1)) - (600 if g and int(g.group(1)) <= 3 else 0)  # 小3までの字は日常で多い

is_kanji = lambda c: 0x4E00 <= c <= 0x9FFF or 0x3400 <= c <= 0x4DBF
base = sorted(c for c in glyphs if not is_kanji(c) and not 0x2E80 <= c <= 0x2FDF)
kanji = [c for c in glyphs if is_kanji(c)]
common = sorted((c for c in kanji if c in freq), key=lambda c: freq[c])[:1024]
rest = sorted(set(kanji) - set(common))


def write(name, cps):
    head = struct.pack("<H", len(cps)) + b"".join(struct.pack("<HH", c, len(glyphs[c])) for c in cps)
    blob = head + b"".join(glyphs[c] for c in cps)
    (out / name).write_bytes(blob)
    return len(blob), len(gzip.compress(blob, 9))


for f in out.glob("*.bin"): f.unlink()
total = [write("base.bin", base)]
for i in range(0, len(common), 256): total.append(write(f"c{i // 256}.bin", common[i:i + 256]))
starts = []
for i in range(0, len(rest), 256):
    part = rest[i:i + 256]; starts.append(part[0]); total.append(write(f"r{i // 256}.bin", part))
(out / "index.json").write_text(json.dumps({"common": "".join(map(chr, common)), "rest": starts}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("chars", len(glyphs), "files", len(total), "raw", sum(t[0] for t in total), "gz", sum(t[1] for t in total))
print("base", total[0], "common", total[1:5])
print("most common:", "".join(map(chr, common[:60])))
