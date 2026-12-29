import { handOf, type Hand } from "@/lib/board/hand";
import { glyphOf } from "@/lib/board/glyphs";
import { layoutGlyph, splitChars, type Ink } from "@/lib/board/layout";
import { hash, rng } from "@/lib/board/random";

// 習字の筆。穂先が左上を向いた葉の形を、書き順の線にそって押していく。
// 穂の向きが変わらないので、横線の入りと終わりは斜めに、角は太く、払いは細く、ひとりでに決まる。

/** 半紙の大きさ (mm)。座標はすべて、この mm で考える */
export const SHEET = { w: 243, h: 334 };
export const WORD_MAX = 6;

export const BRUSH = {
  /** 線の太さの半分。字の大きさに対する比 (10cm の字に 1cm の線) */
  radius: 0.05,
  /** 穂の長さと幅の半分。線の太さの半分に対する比 */
  long: 1.24,
  wide: 0.66,
  /** 骨組みをゆがめる強さ。字のはしで、字の大きさの 1 割ほど動く */
  bend: 0.17,
  /** 筆を進める速さ (mm / 秒) と、次の画へ移る間 (秒) */
  speed: 210,
  lift: 0.13,
  /** 新しい字の前に、墨をつけ直す間 (秒) */
  dip: 0.35,
};

/** 筆が紙に触れた 1 か所。r は太さの半分、dry はかすれ 0..1、t は書きはじめからの秒 */
type Dab = { x: number; y: number; r: number; dx: number; dy: number; u: number; dry: number; t: number };
export type BrushStroke = { dabs: Dab[]; seed: number; from: number; to: number };
export type BrushSheet = { strokes: BrushStroke[]; total: number };

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 筆を持ったときの、その人らしさ */
type Way = { heavy: number; big: number; x: number; y: number; dry: number; lean: number; tail: number };
function wayOf(hand: Hand): Way {
  const r = rng(hand.seed ^ 0x5f3759);
  const j = (w: number) => (r() * 2 - 1) * w;
  const loose = hand.mess;
  return {
    heavy: Math.min(1.5, Math.max(0.62, 1 + (hand.weight - 1) * 2.6 + j(0.34))),
    big: 1 + j(0.1) - loose * 0.03,
    x: j(3 + loose * 13),
    y: j(2 + loose * 11),
    dry: Math.max(0, loose * 0.5 + j(0.2)),
    lean: j(loose * 0.05),
    tail: 2.5 + j(1.1),
  };
}

/**
 * 骨組みのくせ。頭でっかち、尻すぼみ、左右のかたより、横線のそりなど。画の長さと角度が、人ごとに 1 割ほど変わる。
 * 字ぜんたいをなめらかにゆがめるので、画と画のつながりは切れない。u, v はまん中からの位置 (字の大きさに対する比)
 */
function bender(ch: string, hand: Hand, strokes: number, salt: number): (u: number, v: number) => [number, number] {
  const who = rng(hand.seed ^ 0x2f1b), it = rng(hash(ch) ^ (hand.seed + salt * 31));
  const most = BRUSH.bend * (0.8 + hand.mess * 0.5) * Math.min(1, Math.max(0.42, 1.25 - strokes * 0.05));
  // その人のいつものくせと、その 1 字だけのくずれを、半分ずつ
  const c = Array.from({ length: 8 }, () => ((who() * 2 - 1) * 0.55 + (it() * 2 - 1) * 0.6) * most);
  return (u, v) => [
    u + c[0] * u * v * 2.2 + c[1] * (v * v - 0.08) * 1.5 + c[2] * (u * u - 0.08) * 1.4 + c[3] * u,
    v + c[4] * u * v * 2 + c[5] * (u * u - 0.08) * 1.3 + c[6] * (v * v - 0.08) * 1.5 + c[7] * v,
  ];
}
/** 大きく筆で書くと、くせはペンのときよりはっきり出る */
const louder = (h: Hand): Hand => ({ ...h, rise: h.rise * 1.35, slant: h.slant * 1.4, aspect: 1 + (h.aspect - 1) * 1.5, mess: Math.min(1, h.mess * 1.7) });

/** ことばを書く所。左に名前の場所を取り、ほかの三方は紙の幅の 8% より多くあける */
const AREA = [40, 21, SHEET.w - 20.5, SHEET.h - 23] as const;

/** 半紙に、ことばを割りつける。2 字までは 1 行、それより長ければ右から 2 行 */
function places(n: number): { x: number; y: number; w: number; h: number }[] {
  const [left, top, right, bottom] = AREA;
  const cols = n <= 2 ? 1 : 2, rows = Math.ceil(n / cols);
  const cw = (right - left) / cols, ch = (bottom - top) / rows;
  const w = Math.min(cw * (cols === 1 ? 0.88 : 1.12), ch * 1.08), h = Math.min(ch * 0.94, w * (cols === 1 ? 1.03 : 1.22));
  return Array.from({ length: n }, (_, i) => ({ x: right - cw * (Math.floor(i / rows) + 0.5), y: top + ch * ((i % rows) + 0.5), w, h }));
}

function press(ink: Ink, R: number, wet: number, way: Way, mess: number, q: () => number): Dab[] {
  const p = ink.pts, n = p.length / 4, end = ink.end ?? "stop";
  const len = [0];
  for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(p[i * 4] - p[i * 4 - 4], p[i * 4 + 1] - p[i * 4 - 3]));
  let L = len[n - 1];
  if (L < 0.01) return [];
  const on = (u: number): [number, number] => {
    let i = 1;
    while (i < n - 1 && len[i] < u) i++;
    const t = Math.min(1, Math.max(0, (u - len[i - 1]) / Math.max(1e-6, len[i] - len[i - 1])));
    const f = (c: number) => {
      const b = p[i * 4 - 4 + c], d = p[i * 4 + c], a = i > 1 ? p[i * 4 - 8 + c] : b, e = i < n - 1 ? p[i * 4 + 4 + c] : d;
      return 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t);
    };
    return [f(0), f(1)];
  };
  let at = on;
  const dir = (u: number, h: number): [number, number] => {
    const [ax, ay] = at(Math.max(0, u - h)), [bx, by] = at(Math.min(L, u + h));
    const l = Math.hypot(bx - ax, by - ay) || 1;
    return [(bx - ax) / l, (by - ay) / l];
  };
  // 角を探す
  const corners: { u: number; k: number }[] = [];
  for (let u = R; u < L - R * 0.6; u += R * 0.4) {
    const [ax, ay] = dir(u - R * 0.8, R * 0.5), [bx, by] = dir(u + R * 0.8, R * 0.5);
    const turn = Math.acos(Math.max(-1, Math.min(1, ax * bx + ay * by)));
    if (turn > 0.7) {
      const c = corners[corners.length - 1];
      if (c && u - c.u < R * 2.4) {
        if (turn > c.k) Object.assign(c, { u, k: turn });
      } else corners.push({ u, k: turn });
    }
  }
  const [ex, ey] = dir(L - R * 0.6, R * 0.6);
  // 右はらい: 右下 (か真横) へ長くのびて終わる線
  const wide = end === "sweep" && ex > 0.45 && ey > -0.05 && L > R * 5;
  const dot = L < R * 5;
  if (wide) {
    // いちばん強く押したところから、筆を起こしながら真横へ抜く
    const bend = L * 0.76, tail = L - bend + R * way.tail, [bx, by] = on(bend), [vx, vy] = dir(bend, R);
    at = (u) => {
      if (u <= bend) return on(u);
      let x = bx, y = by;
      const d = u - bend, k = 8;
      for (let i = 0; i < k; i++) {
        const m = smooth(0, 0.55, ((i + 0.5) / k) * (d / tail));
        const gx = vx + (0.99 - vx) * m, gy = vy + (0.1 - vy) * m, l = Math.hypot(gx, gy);
        x += (gx / l) * (d / k);
        y += (gy / l) * (d / k);
      }
      return [x, y];
    };
    L = bend + tail;
  }
  const out: Dab[] = [];
  const f1 = q() * 9, f2 = q() * 9;
  const push = (x: number, y: number, r: number, dx: number, dy: number, u: number, dry: number) => out.push({ x, y, r: Math.max(0.1, r), dx, dy, u, dry, t: 0 });
  // 入り: 左上から斜めに筆を置く
  const open = wide ? 0.55 : dot ? 0.74 : 0.96;
  for (let k = 0; k < 3; k++) {
    const t = k / 3, o = (1 - t) * R * 0.42;
    push(p[0] - o, p[1] - o, R * (0.5 + 0.45 * t) * open, 0.7, 0.7, 0, 0);
  }
  for (let u = 0; u <= L + 1e-6; ) {
    const [x, y] = at(u), [dx, dy] = dir(u, R * 0.5);
    const t = u / L, rest = L - u;
    // 横は細く、縦は太く。右下へ進むときは穂の幅が狭くなるので、そのぶん押す
    let w = 0.86 + 0.2 * Math.abs(dy) + 0.24 * Math.max(0, dx * dy) * 2;
    if (!dot) w *= 1 - 0.12 * Math.sin(Math.PI * Math.min(1, t * 1.05));
    for (const c of corners) w *= 1 + 0.16 * Math.min(1, c.k) * Math.exp(-(((u - c.u) / (R * 1.3)) ** 2));
    if (dot) w *= 0.76 + 0.36 * t;
    let dry = 0;
    if (wide) {
      w = 0.55 + 0.85 * smooth(0.05, 0.68, t);
      w *= 1 - 0.975 * Math.max(0, (t - 0.64) / 0.36) ** 0.82;
    } else if (end === "sweep") {
      w *= 1 - 0.97 * smooth(0.36, 1.02, t) ** 1.15;
      // 短い払いは、かすれる前に抜ける
      dry = smooth(0.62, 1, t) * 0.75 * smooth(6, 11, L / R);
    } else if (end === "hook") {
      const tail = Math.min(L * 0.3, R * 3.4);
      if (rest < tail) w *= 1 - 0.96 * smooth(0, 1, 1 - rest / tail);
    } else if (end === "soft" && !dot) {
      const tail = L * 0.4;
      if (rest < tail) {
        w *= 1 - 0.8 * smooth(0, 1, 1 - rest / tail);
        dry = smooth(0.5, 1, 1 - rest / tail) * 0.5;
      }
    } else w *= 1 + 0.07 * Math.exp(-rest / (R * 0.8));
    // 墨が減ると、線の途中もかすれる
    dry = Math.min(0.85, dry * (0.35 + way.dry + (1 - wet)) + Math.max(0, 0.45 + way.dry * 0.5 - wet) * smooth(0.25, 0.8, t));
    push(x, y, R * w * (1 + (0.02 * Math.sin((u / R) * 0.8 + f1) + 0.014 * Math.sin((u / R) * 2.1 + f2)) * (1 + mess)), dx, dy, u, dry);
    if (u >= L) break;
    u = Math.min(L, u + Math.max(0.4, R * (w < 0.5 ? 0.16 : 0.32)));
  }
  // とめ: 横線は右下へ少し押さえる
  if (end === "stop") {
    const e = out[out.length - 1];
    for (let k = 1; k <= 2; k++) push(e.x + R * 0.08 * k * Math.abs(ex), e.y + R * 0.09 * k, e.r, ex, ey, L, 0);
  }
  return out;
}

const STAND = "ー〜～―—–-…‥（）()「」『』【】〈〉《》＝=";
const SMALL = "ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ";
/** 筆で書ける字だけにする。字のデータを読みこんだあとで使う */
export const brushable = (s: string, max = WORD_MAX): string[] => splitChars(s).filter((c) => c.trim() && glyphOf(c)).slice(0, max);

/** 字の並びを、筆づかいにする */
function writeChars(chars: string[], where: { x: number; y: number; w: number; h: number }[], hand: Hand, way: Way, salt: number, start: number): BrushSheet {
  const strokes: BrushStroke[] = [];
  let t = start;
  chars.forEach((ch, i) => {
    const { x, y, w, h } = where[i], q = rng(hash(ch) ^ (hand.seed + salt + i * 91));
    const size = w * way.big * (1 + (q() - 0.5) * hand.mess * 0.2), tall = h / w;
    const cx = x + way.x * (w / 100) + way.lean * (y - SHEET.h / 2) + (q() - 0.5) * hand.mess * w * 0.09;
    const cy = y + way.y * (w / 100) + (q() - 0.5) * hand.mess * w * 0.09;
    const inks = layoutGlyph(ch, 0, 0, size, hand, salt + i * 7919), bend = bender(ch, hand, inks.length, salt + i);
    // 縦書きなので、のばす棒とかっこは寝かせず立て、点と小さいかなは右上へ寄せる
    const stand = STAND.includes(ch), [ox, oy] = "、。，．".includes(ch) ? [0.58, -0.58] : SMALL.includes(ch) ? [0.1, -0.1] : [0, 0];
    for (const k of inks) for (let j = 0; j < k.pts.length; j += 4) {
      const [bx, by] = bend(k.pts[j] / size, k.pts[j + 1] / size), px = bx * size, py = by * size;
      k.pts[j] = cx + (stand ? -py : px) + ox * w;
      k.pts[j + 1] = cy + (stand ? px : py) * tall + oy * h;
    }
    // 画数の多い字は細く
    const R = size * BRUSH.radius * way.heavy * Math.min(1.12, Math.max(0.56, (7 / Math.max(1, inks.length)) ** 0.4));
    if (i) t += BRUSH.dip * (w / 100);
    let wet = 1;
    for (const ink of inks) {
      // 濁点は細く。太い字の人でも、2 つの点がくっつかない
      const dabs = press(ink, ink.thin ? Math.min(R * 0.72, size * 0.036) : R, wet, way, hand.mess, q);
      const from = t;
      let px = dabs[0]?.x ?? 0, py = dabs[0]?.y ?? 0;
      for (const d of dabs) {
        // 払いは速く、入りと角はゆっくり
        t += (Math.hypot(d.x - px, d.y - py) / BRUSH.speed) * (d.dry > 0.1 ? 0.62 : 1) + 0.0004;
        d.t = t;
        px = d.x;
        py = d.y;
      }
      strokes.push({ dabs, seed: hash(`${ch}${i}${strokes.length}`) ^ hand.seed, from, to: t });
      t += BRUSH.lift * (w / 100);
      wet -= (dabs.length ? dabs[dabs.length - 1].u : 0) / (size * 9);
    }
  });
  return { strokes, total: t };
}

/** はみ出しそうなら、少し寄せて小さくして、紙に収める */
function fit(s: BrushSheet, box: readonly [number, number, number, number]): void {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const st of s.strokes) for (const d of st.dabs) {
    l = Math.min(l, d.x - d.r);
    r = Math.max(r, d.x + d.r);
    t = Math.min(t, d.y - d.r);
    b = Math.max(b, d.y + d.r);
  }
  if (l > r) return;
  const k = Math.min(1, (box[2] - box[0]) / (r - l), (box[3] - box[1]) / (b - t));
  const cx = (l + r) / 2, cy = (t + b) / 2, hw = ((r - l) / 2) * k, hh = ((b - t) / 2) * k;
  const nx = Math.min(box[2] - hw, Math.max(box[0] + hw, cx)), ny = Math.min(box[3] - hh, Math.max(box[1] + hh, cy));
  if (k === 1 && nx === cx && ny === cy) return;
  for (const st of s.strokes) for (const d of st.dabs) {
    d.x = nx + (d.x - cx) * k;
    d.y = ny + (d.y - cy) * k;
    d.r *= k;
  }
}

/** ことばと名前を、その人の字の筆づかいにする */
export function brushSheet(word: string, name: string, seed: number): BrushSheet {
  const hand = louder(handOf(seed)), way = wayOf(hand), chars = brushable(word), sign = brushable(name, 9);
  const main = writeChars(chars, places(chars.length), hand, way, 0, 0);
  fit(main, AREA);
  // 名前は細い筆で、左のはしに
  const s = Math.min(21, 210 / Math.max(1, sign.length)), pitch = s * 1.12, top = SHEET.h - 20 - pitch * sign.length;
  const small = writeChars(sign, sign.map((_, i) => ({ x: 24, y: top + pitch * (i + 0.5), w: s, h: s })), hand, { ...way, heavy: 0.94 + (way.heavy - 1) * 0.4, x: 0, y: 0, dry: 0 }, 5000, main.total + 0.4);
  return { strokes: [...main.strokes, ...small.strokes], total: small.total };
}

/** 先生の花丸。朱の筆で、うずまきから花びらまで一筆で書く。中心は 0,0、大きさは半径 40mm ほど */
export function flowerMark(seed: number): BrushSheet {
  const q = rng(seed), p: [number, number][] = [];
  const a0 = -1.9 + (q() - 0.5), turns = 2.5, w1 = q() * 6, w2 = q() * 6;
  const wob = (a: number) => 1 + 0.045 * Math.sin(a * 1.3 + w1) + 0.03 * Math.sin(a * 2.6 + w2);
  const spin = turns * Math.PI * 2;
  for (let i = 0; i <= 90; i++) {
    const t = i / 90, a = a0 + spin * t, r = (2.5 + 19 * t ** 0.86) * wob(a);
    p.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const petals = 7, a1 = a0 + spin;
  for (let i = 0; i < petals; i++) {
    const deep = 12.5 + q() * 4;
    for (let k = 1; k <= 16; k++) {
      const s = k / 16, a = a1 + ((i + s) / petals) * (Math.PI * 2 + 0.16), r = (22.5 + deep * Math.sin(Math.PI * s) ** 0.62) * (1 + 0.02 * Math.sin(a + w1));
      p.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  }
  const dabs: Dab[] = [];
  let t = 0, u = 0;
  for (let i = 0; i < p.length; i++) {
    const [x, y] = p[i], [px, py] = p[Math.max(0, i - 1)], d = Math.hypot(x - px, y - py);
    const steps = Math.max(1, Math.ceil(d / 0.9));
    for (let k = 1; k <= steps; k++) {
      const f = k / steps;
      u += d / steps;
      t += d / steps / 620;
      const end = Math.min(1, (p.length - 1 - i + 1 - f) / 9);
      dabs.push({ x: px + (x - px) * f, y: py + (y - py) * f, r: (1.5 + 0.22 * Math.sin(u * 0.05 + w2)) * (0.35 + 0.65 * end), dx: d ? (x - px) / d : 1, dy: d ? (y - py) / d : 0, u, dry: 0, t });
    }
  }
  return { strokes: [{ dabs, seed, from: 0, to: t }], total: t };
}

// 穂の形。軸は左上から右下。先はとがり、腹は右下に寄る
const LEAF: [number, number][] = (() => {
  const N = 26, o: [number, number][] = [], c = Math.SQRT1_2;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, s = Math.cos(a), v = Math.sin(a);
    const along = s * BRUSH.long, across = v * BRUSH.wide * (1 + 0.32 * s) * (s < -0.55 ? 0.86 : 1);
    o.push([(along - across) * c, (along + across) * c]);
  }
  return o;
})();

/** 続けて触れた 2 か所を、すきまなくつなぐ */
function sweep(g: CanvasRenderingContext2D, a: Dab, b: Dab): void {
  const n = LEAF.length;
  for (let i = 0; i < n; i++) {
    const p = LEAF[i], q = LEAF[(i + 1) % n];
    const x0 = a.x + p[0] * a.r, y0 = a.y + p[1] * a.r, x1 = a.x + q[0] * a.r, y1 = a.y + q[1] * a.r;
    const x2 = b.x + q[0] * b.r, y2 = b.y + q[1] * b.r, x3 = b.x + p[0] * b.r, y3 = b.y + p[1] * b.r;
    // 向きをそろえて、重なりが打ち消しあわないようにする
    const area = (x2 - x0) * (y3 - y1) - (x3 - x1) * (y2 - y0);
    g.moveTo(x0, y0);
    if (area >= 0) {
      g.lineTo(x1, y1);
      g.lineTo(x2, y2);
      g.lineTo(x3, y3);
    } else {
      g.lineTo(x3, y3);
      g.lineTo(x2, y2);
      g.lineTo(x1, y1);
    }
    g.closePath();
  }
}
function leaf(g: CanvasRenderingContext2D, d: Dab): void {
  LEAF.forEach(([x, y], i) => (i ? g.lineTo(d.x + x * d.r, d.y + y * d.r) : g.moveTo(d.x + x * d.r, d.y + y * d.r)));
  g.closePath();
}

/** 進む向きに対する、穂の幅の半分 */
const span = (d: Dab) => {
  const c = Math.SQRT1_2, along = (d.dx - d.dy) * c, across = (d.dx + d.dy) * c;
  return d.r * Math.hypot(BRUSH.long * along, BRUSH.wide * 1.08 * across);
};
/** かすれ。穂の毛 1 本ずつの跡を、墨の残ったところだけ引く */
const HAIRS = 17;
function hairs(g: CanvasRenderingContext2D, a: Dab, b: Dab, seed: number): void {
  const wa = span(a) * 2, wb = span(b) * 2;
  for (let i = 0; i < HAIRS; i++) {
    const v = (i + 0.5) / HAIRS - 0.5;
    // 毛ごとに長くのびるむら
    const k = (seed % 9973) * 0.01 + i * 12.9898;
    const n = 0.5 + 0.34 * Math.sin(k * 3.1) + 0.2 * Math.sin(k * 7.7 + b.u * 0.13) + 0.1 * Math.sin(k * 1.3 + b.u * 0.31);
    if (n < b.dry * (0.75 + Math.abs(v) * 0.7)) continue;
    g.moveTo(a.x - a.dy * v * wa, a.y + a.dx * v * wa);
    g.lineTo(b.x - b.dy * v * wb, b.y + b.dx * v * wb);
  }
}

const DRY = 0.12;
/** t0..t1 秒のあいだに筆が触れたところを描く */
export function drawBrush(g: CanvasRenderingContext2D, s: BrushSheet, t0: number, t1: number, color = "#1a191c"): void {
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineCap = "round";
  for (const st of s.strokes) {
    if (st.to < t0 || st.from > t1) continue;
    const D = st.dabs;
    g.beginPath();
    for (let i = 0; i < D.length; i++) {
      const b = D[i];
      if (b.t < t0 || b.t > t1 || b.dry > DRY) continue;
      if (i) sweep(g, D[i - 1], b);
      leaf(g, b);
    }
    g.fill();
    for (let i = 1; i < D.length; i++) {
      const b = D[i];
      if (b.dry <= DRY || b.t < t0 || b.t > t1) continue;
      g.beginPath();
      g.lineWidth = Math.max(0.12, ((span(b) * 2) / HAIRS) * 1.45);
      hairs(g, D[i - 1], b, st.seed);
      g.stroke();
    }
  }
}

// ---- 墨が紙になじむ ----

/** くり返して使えるゆらぎ。粗い雲と、紙の繊維 */
const TILE = 256;
let tiles: { cloud: Float32Array; fiber: Float32Array } | null = null;
function noise() {
  if (tiles) return tiles;
  const make = (cx: number, cy: number, seed: number) => {
    const r = rng(seed), g = Float32Array.from({ length: cx * cy }, () => r()), o = new Float32Array(TILE * TILE);
    const at = (i: number, j: number) => g[(j % cy) * cx + (i % cx)], f = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const u = (x / TILE) * cx, v = (y / TILE) * cy, i = Math.floor(u), j = Math.floor(v), a = f(u - i), b = f(v - j);
      o[y * TILE + x] = (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    }
    return o;
  };
  const a = make(6, 7, 3), b = make(17, 13, 5), c = make(120, 74, 7), d = make(52, 118, 9);
  return (tiles = { cloud: a.map((v, i) => v * 0.65 + b[i] * 0.35), fiber: c.map((v, i) => v * 0.5 + d[i] * 0.5) });
}

/** 縦横に r 画素ずつならす */
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const mid = new Float32Array(src.length), out = new Float32Array(src.length), n = r * 2 + 1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) s += src[y * w + x + r];
      if (x - r - 1 >= 0) s -= src[y * w + x - r - 1];
      if (x >= 0) mid[y * w + x] = s / n;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h) s += mid[(y + r) * w + x];
      if (y - r - 1 >= 0) s -= mid[(y - r - 1) * w + x];
      if (y >= 0) out[y * w + x] = s / n;
    }
  }
  return out;
}

/** 書き終わった墨を、紙になじませた絵。ふちは繊維にそって 0.5mm ほどにじみ、太い線の中には、墨のうすい所ができる */
export function soaked(ink: HTMLCanvasElement, seed: number): HTMLCanvasElement {
  const w = ink.width, h = ink.height, k = w / SHEET.w;
  const im = ink.getContext("2d")!.getImageData(0, 0, w, h), d = im.data;
  const a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] / 255;
  const near = blur(a, w, h, Math.max(1, Math.round(k * 0.5))), deep = blur(a, w, h, Math.max(2, Math.round(k * 1.7)));
  const { cloud, fiber } = noise(), ox = seed % TILE, oy = (seed >>> 8) % TILE;
  const sc = 2.1 / k, sf = 3.4 / k;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (near[i] < 0.02) continue;
    const c = cloud[((((y * sc) | 0) + oy) % TILE) * TILE + ((((x * sc) | 0) + ox) % TILE)];
    const f = fiber[((((y * sf) | 0) + oy) % TILE) * TILE + ((((x * sf) | 0) + ox) % TILE)];
    const halo = Math.min(1, Math.max(0, (near[i] - 0.04 - 0.34 * f) / 0.42)) * 0.72;
    const pale = smooth(0.55, 1, deep[i]) * smooth(0.34, 0.74, c) * 0.34 + (f - 0.5) * 0.08;
    const m = Math.max(0, pale) + (halo > a[i] ? 0.2 : 0);
    d[i * 4] = 23 + 70 * m;
    d[i * 4 + 1] = 22 + 68 * m;
    d[i * 4 + 2] = 26 + 72 * m;
    d[i * 4 + 3] = Math.max(a[i] * (1 - pale * 0.22), halo) * 255;
  }
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  out.getContext("2d")!.putImageData(im, 0, 0);
  return out;
}
