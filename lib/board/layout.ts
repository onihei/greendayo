import { glyphOf, normalize, type End } from "./glyphs";
import { rng, hash } from "./random";
import type { Hand } from "./hand";
import { CHALK } from "./tuning";

/** 板に引く 1 本の線。pts は [x, y, 太さの半分, 力] の並び (板の px) */
/** thin は、ほかの画に対する線の太さ (濁点など) */
export type Ink = { pts: Float32Array; color: number; seed: number; end?: End; thin?: number };
/** 書き順データの無い字 (絵文字など)。端末の字の形をチョークで写す */
export type Stamp = { ch: string; x: number; y: number; size: number; angle: number };

/** at は、文章の何番目の字か (改行などは箱を持たないので、並びの番号とはずれる) */
export type CharBox = { ch: string; x: number; y: number; w: number; line: number; at: number };
/** 1 行。from から to の手前までの字が並ぶ。y は左はしでの行のまん中、slope は行の傾き、end は書き終わりの x */
export type Line = { from: number; to: number; y: number; slope: number; end: number };
export type TextInk = {
  /** 字ごとに分けた線。アニメーションとカーソルに使う */
  chars: { inks: Ink[]; stamp: Stamp | null; box: CharBox }[];
  width: number;
  height: number;
  /** 書き終わりの位置 */
  caret: { x: number; y: number };
  lines: Line[];
  /** 言葉の途中で折り返した所の数 */
  splits: number;
};

const NO_HEAD = "、。，．,.!?！？」』）)】〉》］]｝}ー〜…‥・:;：；ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々ゝゞ゛゜%％";
const NO_TAIL = "「『（(【〈《［[｛{";
const LINE = 1.3;

/** チョークは大きな字ほど太くなるが、字の大きさほどには太らない */
export const chalkWidth = (size: number) => CHALK.width * Math.pow(size / CHALK.size, 0.55);
/** 画数の多い字は、つぶれないように、角を立てて細く書く。least = いちばん細いときの割合 (チョークの場合) */
const finer = (strokes: number, least: number) => Math.min(1, Math.max(least, 1.06 - 0.026 * strokes));
const LEAST = 0.58;
/** 1 字ごとに、いつもの形からどれだけくずれるか。ていねいな人でも、判子のようには書けない */
const loose = (h: Hand) => (h.mess > 0 ? Math.min(1, 0.42 + 0.9 * h.mess) : 0);
/** くずれの大きさ。大きさ・傾き (rad)・上下・画のはし。どれも字の大きさに対する比の、片側ぶん */
const LOOSE = { size: 0.075, turn: 0.045, lift: 0.042, tip: 0.046 };

const isKana = (c: string) => /[ぁ-ゟァ-ヿ]/.test(c);
const isHalf = (c: string) => /[!-~°´]/.test(c) && !/[~]/.test(c);
/** 点と丸は、前の字に寄せて書き、うしろをあける (字の大きさに対する比) */
const isStop = (c: string) => "、。，．".includes(c);
const STOP = 0.2;
/** 絵文字。マスいっぱいに描くので、字よりあいだを空ける */
const PICTURE = /\p{Extended_Pictographic}/u;
const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("ja", { granularity: "grapheme" }) : null;

export function splitChars(text: string): string[] {
  const t = normalize(text);
  return segmenter ? Array.from(segmenter.segment(t), (s) => s.segment) : Array.from(t);
}

// ---- 折り返し ----

const isHira = (c: string) => /[ぁ-ゟ]/.test(c);
/** 前の言葉にくっつく、短い言葉。この前では折り返さない */
const TAILS = new Set("は が を に で と も の へ や ね よ か な ぞ ぜ さ わ て た だ し う い れ られ せ させ ば なら です ます まし でし ませ ません ない なかっ たい から まで より けど けれど ので のに なの なので って じゃ ちゃ ながら たり だり いる いた ある あり あっ よう そう だけ しか ほど くらい ぐらい など ござい ください".split(" "));
/** どうしても長い言葉は、この前でなら切ってもよい */
const JOINTS = new Set("ござい ください いる いた ある あり だけ くらい ぐらい など けど けれど ので のに から まで より ながら".split(" "));
const worder = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("ja", { granularity: "word" }) : null;
let wordsOf = "", heads = new Map<number, 1 | 2>();
/** 言葉の始まりの位置 (字の番号)。1 = ふつうの言葉、2 = 長い言葉の継ぎ目 */
function wordHeads(chars: string[]): Map<number, 1 | 2> {
  const t = chars.join("");
  if (t === wordsOf) return heads;
  wordsOf = t;
  heads = new Map();
  if (!worder) return heads;
  const at = new Map<number, number>();
  let n = 0;
  chars.forEach((c, i) => {
    at.set(n, i);
    n += c.length;
  });
  for (const w of worder.segment(t)) {
    const i = at.get(w.index);
    if (i !== undefined && (!TAILS.has(w.segment) || JOINTS.has(w.segment))) heads.set(i, TAILS.has(w.segment) ? 2 : 1);
  }
  return heads;
}
/** 文節の頭か。点や丸のあと、かっこの前、ひらがなから漢字やカタカナに変わる所 */
function phraseHead(chars: string[], k: number): boolean {
  const a = chars[k - 1], b = chars[k];
  if (NO_HEAD.includes(b) || NO_TAIL.includes(a)) return false;
  if (/[\s、。，．！？!?」』）)…]/.test(a) || NO_TAIL.includes(b)) return true;
  return isHira(a) && !isHira(b) && a !== "お" && a !== "ご";
}
/** 言葉の途中で切れないように、折り返す所を少し手前へ動かす。行の終わりが空きすぎるのもきれいでないので、損の少ない所を選ぶ。無ければ null */
function softer(chars: string[], from: number, cut: number, adv: number[], wrap: number): number | null {
  let full = 0;
  for (let k = from; k < cut; k++) full += adv[k];
  let best: number | null = null, least = 0.66;
  for (let k = cut, w = full; k > from && w >= wrap * 0.3; w -= adv[--k]) {
    let loss = 0;
    if (!phraseHead(chars, k)) {
      if (NO_HEAD.includes(chars[k]) || NO_TAIL.includes(chars[k - 1]) || chars[k - 1] === "お" || chars[k - 1] === "ご") continue;
      const head = wordHeads(chars).get(k);
      if (!head) continue;
      loss = head === 1 ? 0.05 : 0.12;
    }
    loss += 1.4 * Math.max(0, 1 - w / wrap) ** 2;
    if (loss < least) {
      least = loss;
      best = k;
    }
  }
  return best;
}

function advance(ch: string, size: number, hand: Hand): number {
  if (ch === " ") return size * 0.38;
  if (ch === "　") return size * 0.96;
  // 手で書くと、「し」は狭く「あ」は広い。字の幅のぶんだけ進む
  const g = glyphOf(ch), half = isHalf(ch);
  const w = g ? g.right - g.left : half ? 0.4 : 0.82;
  return (w * hand.aspect * (isKana(ch) ? hand.kana : 1) * 0.95 + (half ? 0.17 : 0.195) + (isStop(ch) ? STOP : ch === "!" || ch === "?" ? 0.1 : PICTURE.test(ch) ? 0.13 : 0) + hand.gap * 0.8) * size;
}

/** 罫線に座らせない字。下の端が、もともと浮いている */
const FLOATS = "ー〜~-−–—・‥…「」『』（）()｢｣\"'”“’^°´*＊=＝+＋→←↑↓";
/** 罫線の上に書くとき、下の端をどれだけそろえるか。残りは、その字のもとの高さのまま */
const SEAT = 0.8;

/**
 * 文章を、折り返しながら 1 字ずつ線にする。座標は左上が 0,0。pitch は行の間隔 (字の大きさに対する比)、nib は線の太さ (px)。
 * sit を渡すと、字の下の端を、行の下の端からその高さ (px) にそろえる。罫線のある紙に書くとき
 */
export function layoutText(text: string, size: number, wrap: number, hand: Hand, salt = 0, pitch = LINE, nib = chalkWidth(size), sit?: number, least = LEAST): TextInk {
  const chars = splitChars(text);
  const rows: { from: number; to: number }[] = [];
  const adv = chars.map((c, i) => {
    if (c === "\n") return 0;
    // 文の終わりの ! と ? のあとは、ひと息あける
    const breath = (c === "!" || c === "?") && i + 1 < chars.length && /[^\s!?」』）、。]/.test(chars[i + 1]) ? size * 0.42 : 0;
    return advance(c, size, hand) + breath;
  });
  let from = 0, w = 0, splits = 0;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === "\n") {
      rows.push({ from, to: i });
      from = i + 1;
      w = 0;
      continue;
    }
    if (w + adv[i] > wrap && i > from) {
      let cut = i;
      // 行の頭に来てはいけない字は前の行へ、行の終わりに来てはいけない字は次の行へ
      if (NO_HEAD.includes(chars[i])) {
        // 1 字だけなら、はみ出して書く (黒板ではみんなそうする)
        if (w + adv[i] <= wrap + size * 0.7) {
          w += adv[i];
          continue;
        }
        while (cut - 1 > from && NO_HEAD.includes(chars[cut])) cut--;
      }
      while (cut - 1 > from && NO_TAIL.includes(chars[cut - 1])) cut--;
      // 英単語は途中で切らない
      if (/[A-Za-z0-9]/.test(chars[cut])) {
        let b = cut;
        while (b > from && /[A-Za-z0-9'’]/.test(chars[b - 1])) b--;
        if (b > from) cut = b;
      }
      const soft = softer(chars, from, cut, adv, wrap);
      if (soft === null) splits++;
      else cut = soft;
      rows.push({ from, to: cut });
      from = cut;
      while (chars[from] === " " && from < i) from++;
      w = 0;
      for (let k = from; k < i; k++) w += adv[k];
    }
    w += adv[i];
  }
  rows.push({ from, to: chars.length });

  const out: TextInk = { chars: [], width: 0, height: rows.length * size * pitch, caret: { x: 0, y: 0 }, lines: [], splits };
  // 打っている途中で前の字が動かないよう、文章の長さや中身は種に入れない
  const seed = (hand.seed ^ salt) >>> 0;
  const tilt = sit === undefined ? hand.drift : 0;
  let last = { x: 0, y: size * pitch * 0.5 };
  rows.forEach((row, line) => {
    const r = rng(seed + line * 977);
    // 行はまっすぐ書けない。はじめは水平でも、だんだんずれる
    const start = (r() - 0.3) * hand.mess * size * 0.16;
    // 罫線があれば、行は曲がらない
    const free = sit === undefined ? 1 : 0;
    const sag = (r() - 0.5) * hand.mess * 0.05 * free;
    let x = start;
    // のばし棒が続くあいだの、書き終わりの点と、何本目か
    let bar: { x: number; y: number; n: number } | null = null;
    const cy = (line + 0.5) * size * pitch;
    for (let i = row.from; i < row.to; i++) {
      const ch = chars[i];
      const q = rng(hash(ch) ^ (seed + i * 7919));
      const a = adv[i];
      const wave = Math.sin(x * 0.011 + line * 1.7 + (seed % 628) / 100) * hand.mess * size * 0.05 * free;
      const v = loose(hand);
      const y = cy + tilt * x + sag * x + wave + (q() * 2 - 1) * v * LOOSE.lift * size;
      const box: CharBox = { ch, x, y, w: a, line, at: i };
      if (ch === "ー" && bar) {
        // 続く「ーーー」は、手を離さずに 1 本で引く
        const more = chars[i + 1] === "ー" && i + 1 < row.to;
        const k = trail(bar, x + a * (more ? 1 : 0.92), size, nib * hand.weight, hand, q, bar.n * a, more);
        out.chars.push({ inks: [k], stamp: null, box });
        bar = { x: k.pts[k.pts.length - 4], y: k.pts[k.pts.length - 3], n: bar.n + 1 };
      } else if (ch !== " " && ch !== "　") {
        const s = size * (isKana(ch) ? hand.kana : 1) * (1 + (q() * 2 - 1) * v * LOOSE.size);
        const g = glyphOf(ch);
        bar = null;
        if (g) {
          const inks = warp(g.strokes, ch, x + a / 2 - (isStop(ch) ? size * STOP * 0.8 : 0), y, s, nib * finer(g.strokes.length, least), hand, q, (g.left + g.right) / 2, ch === "ー" && chars[i + 1] === "ー" && i + 1 < row.to);
          if (sit !== undefined) seat(inks, (line + 1) * size * pitch - sit, FLOATS.includes(ch) ? y + size * 0.4 : null);
          out.chars.push({ inks, stamp: null, box });
          if (ch === "ー") {
            const p = inks[0].pts;
            bar = { x: p[p.length - 4], y: p[p.length - 3], n: 1 };
          }
        } else out.chars.push({ inks: [], stamp: { ch, x: x + a / 2, y, size: s, angle: (q() - 0.5) * hand.mess * 0.2 }, box });
      } else out.chars.push({ inks: [], stamp: null, box });
      x += a;
    }
    out.width = Math.max(out.width, x);
    last = { x, y: cy + tilt * x + sag * x };
    out.lines.push({ from: row.from, to: row.to, y: cy, slope: tilt + sag, end: x });
  });
  out.caret = last;
  return out;
}

/** k 番目の字の手前に、カーソルを置く所 */
export function caretAt(ink: TextInk, k: number): { x: number; y: number } {
  const last = ink.lines.length - 1;
  // 折り返した所では、次の行の頭に出す
  const l = ink.lines.findIndex((v, i) => k >= v.from && (k < v.to || (k === v.to && ink.lines[i + 1]?.from !== k)));
  if (l < 0 || (l === last && k >= ink.lines[last].to)) return ink.caret;
  const v = ink.lines[l], x = ink.chars.find((c) => c.box.at === k && c.box.line === l)?.box.x ?? v.end;
  return { x, y: v.y + v.slope * x };
}

/** 触った所にいちばん近い、字と字のあいだ。line を渡すと、その行の中から選ぶ */
export function gapAt(ink: TextInk, x: number, y: number, line?: number): number {
  const l = line ?? ink.lines.reduce((b, v, i) => (Math.abs(v.y - y) < Math.abs(ink.lines[b].y - y) ? i : b), 0);
  const v = ink.lines[l];
  if (!v) return 0;
  const c = ink.chars.find((c) => c.box.line === l && x < c.box.x + c.box.w / 2);
  // 行の終わり。折り返した行では、最後の字の手前まで (次の行の頭と同じ番号になるため)
  return c ? c.box.at : ink.lines[l + 1]?.from === v.to ? Math.max(v.from, v.to - 1) : v.to;
}

/** 字を上下に動かして、下の端を floor に近づける。浮いた字は、ふつうの字の下の端 (from) と同じだけ動かす */
function seat(inks: Ink[], floor: number, from: number | null): void {
  let low = -Infinity;
  if (from === null) for (const k of inks) for (let i = 0; i < k.pts.length; i += 4) low = Math.max(low, k.pts[i + 1] + k.pts[i + 2] * 0.8);
  const dy = from === null ? (floor - low) * SEAT : floor - from;
  for (const k of inks) for (let i = 1; i < k.pts.length; i += 4) k.pts[i] += dy;
}

/** のばし棒の続き。前の書き終わりから to まで引く */
function trail(from: { x: number; y: number }, to: number, size: number, width: number, hand: Hand, q: () => number, before: number, more: boolean): Ink {
  const l = to - from.x, n = Math.max(3, Math.round(l / (size * 0.055)) + 1);
  // 右上がりのくせは、長く引くほど寝てくる
  const up = -hand.rise * l * 0.5 * Math.exp(-before / (size * 2)) + (q() * 2 - 1) * size * 0.03 * loose(hand);
  const sway = (q() * 2 - 1) * size * 0.02;
  const pts = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    pts[i * 4] = from.x + l * t;
    pts[i * 4 + 1] = from.y + up * t * t * (3 - 2 * t) + Math.sin(t * Math.PI * 2) * sway;
  }
  press(pts, l, width, "stop", q, before, more ? size : 0);
  return { pts, color: 0, seed: hand.seed / 4294967296, end: "stop" };
}

/** 骨組みを、その人の字にゆがめて、チョークの力の入れ方をつける */
function warp(
  strokes: { pts: Float32Array; end: End; thin?: number }[],
  ch: string,
  cx: number,
  cy: number,
  s: number,
  nib: number,
  hand: Hand,
  q: () => number,
  mid: number,
  more = false,
): Ink[] {
  const v = loose(hand);
  const rot = (q() * 2 - 1) * v * LOOSE.turn;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const ax = hand.aspect * (1 + (q() * 2 - 1) * v * 0.05);
  // こみいった字は、くずしすぎると読めない
  const tip = v * LOOSE.tip * Math.min(1, Math.max(0.42, 1.24 - strokes.length * 0.05));
  const width = nib * hand.weight;
  const seed0 = hash(ch) ^ hand.seed;
  return strokes.map((st, si) => {
    const n = st.pts.length / 2;
    const p = new Float64Array(st.pts);
    // 丸い字は角を曲線にする
    const pass = Math.round(hand.round * 5);
    for (let k = 0; k < pass; k++) {
      let px = p[0], py = p[1];
      for (let i = 1; i < n - 1; i++) {
        const x = p[i * 2], y = p[i * 2 + 1];
        p[i * 2] = x * 0.5 + (px + p[i * 2 + 2]) * 0.25;
        p[i * 2 + 1] = y * 0.5 + (py + p[i * 2 + 3]) * 0.25;
        px = x;
        py = y;
      }
    }
    // 画の両はしを、べつべつにずらす。短い点は、向きが変わらないようにそろえて動かす
    const e = n - 1, span = Math.hypot(p[e * 2] - p[0], p[e * 2 + 1] - p[1]);
    const free = Math.min(1, span / 0.42), dot = Math.min(1, 0.4 + span);
    const dx = (q() * 2 - 1) * tip * dot, dy = (q() * 2 - 1) * tip * dot;
    const ex = (q() * 2 - 1) * tip * free, ey = (q() * 2 - 1) * tip * free;
    const wob = hand.mess * 0.013;
    const f1 = 3 + q() * 4, f2 = 3 + q() * 4, p1 = q() * 6.28, p2 = q() * 6.28;
    const pts = new Float32Array(n * 4);
    let len = 0;
    for (let i = 0; i < n; i++) {
      const t = i / Math.max(1, n - 1);
      const x = p[i * 2] - mid + dx + ex * (t - 0.5) + Math.sin(t * f1 + p1) * wob;
      const y = p[i * 2 + 1] + dy + ey * (t - 0.5) + Math.sin(t * f2 + p2) * wob;
      // 右上がりと傾き
      const wx = x * ax - y * hand.slant;
      const wy = y - x * hand.rise;
      pts[i * 4] = cx + (wx * cos - wy * sin) * s;
      pts[i * 4 + 1] = cy + (wx * sin + wy * cos) * s;
      if (i > 0) len += Math.hypot(pts[i * 4] - pts[i * 4 - 4], pts[i * 4 + 1] - pts[i * 4 - 3]);
    }
    press(pts, len, width * (st.thin ?? 1), st.end, q, 0, more ? s : 0);
    return { pts, color: 0, seed: ((seed0 + si * 131) >>> 0) / 4294967296, end: st.end, thin: st.thin };
  });
}

/** 線の始まりは強く当て、途中は少し抜き、終わりは止めるか払う。before と after は、前後に線が続く長さ */
export function press(pts: Float32Array, len: number, width: number, end: End, q: () => number, before = 0, after = 0): void {
  const n = pts.length / 4;
  const base = 0.8 + (q() - 0.5) * 0.14;
  const f = 0.05 + q() * 0.05, ph = q() * 6.28;
  let u = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) u += Math.hypot(pts[i * 4] - pts[i * 4 - 4], pts[i * 4 + 1] - pts[i * 4 - 3]);
    const rest = len - u + after, on = u + before;
    let p = base + Math.sin(u * f + ph) * 0.09;
    let w = 1 + Math.sin(u * f * 1.7 + ph * 2) * 0.05;
    p += 0.2 * Math.exp(-on / 3);
    w += 0.1 * Math.exp(-on / 2.5);
    if (end === "stop") {
      p += 0.14 * Math.exp(-rest / 2.5);
      w += 0.06 * Math.exp(-rest / 2);
    } else {
      const tail = end === "sweep" ? Math.max(10, len * 0.42) : end === "hook" ? Math.max(6, len * 0.16) : Math.max(5, len * 0.2);
      const depth = end === "soft" ? 0.35 : 0.62;
      if (rest < tail) {
        const t = 1 - rest / tail;
        p *= 1 - depth * t * t;
        w *= 1 - depth * 0.72 * t * t;
      }
    }
    pts[i * 4 + 2] = (width / 2) * w;
    pts[i * 4 + 3] = Math.min(1, p);
  }
}

/** 1 字だけを、まん中 cx,cy に書く。習字に使う */
export function layoutGlyph(ch: string, cx: number, cy: number, size: number, hand: Hand, salt = 0): Ink[] {
  const g = glyphOf(ch);
  if (!g) return [];
  return warp(g.strokes, ch, cx, cy, size * (isKana(ch) ? hand.kana : 1), size * 0.1, hand, rng(hash(ch) ^ (hand.seed + salt)), isHalf(ch) ? (g.left + g.right) / 2 : 0);
}

/** 縦書き。日付や日直の欄に使う */
export function layoutColumn(text: string, size: number, hand: Hand, pitch = 1.12): Ink[] {
  const out: Ink[] = [];
  splitChars(text).forEach((ch, i) => {
    const g = glyphOf(ch);
    if (!g) return;
    const q = rng(hash(ch) ^ (hand.seed + i * 7919));
    out.push(...warp(g.strokes, ch, 0, (i + 0.5) * size * pitch, size * (isKana(ch) ? hand.kana : 1), chalkWidth(size), hand, q, 0));
  });
  return out;
}
