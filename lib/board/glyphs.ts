import { symbolStrokes } from "./symbols";

// 書き順データ (public/strokes) の読み込み。よく使う字から 256 字ずつに分けてあり、要るぶんだけ取りに行く。

/** 1 画。pts は字の大きさを 1 とした座標 (まん中が 0,0)、等間隔の点。thin は、ほかの画に対する線の太さ */
export type GlyphStroke = { pts: Float32Array; end: End; thin?: number };
export type End = "stop" | "sweep" | "hook" | "soft";
export type Glyph = { strokes: GlyphStroke[]; left: number; right: number };

const STEP = 0.055;
const BASE = "/strokes/";
/** 1 週間は手もとに残る。データを作り直したら、ここを上げる */
const REV = "?v=1";

type Index = { common: string; rest: number[] };
const packs = new Map<string, Promise<void>>();
const loaded = new Set<string>();
const raw = new Map<string, Uint8Array>();
const ready = new Map<string, Glyph | null>();
let index: Index | null = null;
let indexLoad: Promise<void> | null = null;

/** 取りに行って失敗したら、この秒だけ待ってやり直す。圏外なら、すぐにあきらめて端末の字で書く */
const AGAIN = [1, 4];

async function get(file: string): Promise<Response> {
  for (let n = 0; ; n++) {
    try {
      const r = await fetch(`${BASE}${file}${REV}`);
      if (r.ok) return r;
      throw new Error(`strokes ${file}: ${r.status}`);
    } catch (e) {
      if (n >= AGAIN.length || !navigator.onLine) throw e;
      await new Promise((ok) => setTimeout(ok, AGAIN[n] * 1000));
    }
  }
}

function loadIndex(): Promise<void> {
  return (indexLoad ??= get("index.json")
    .then((r) => r.json() as Promise<Index>)
    .then((j) => {
      index = j;
    })
    .catch((e) => {
      indexLoad = null;
      throw e;
    }));
}

function loadPack(name: string): Promise<void> {
  let p = packs.get(name);
  if (!p) {
    p = get(`${name}.bin`)
      .then((r) => r.arrayBuffer())
      .then((buf) => {
        const v = new DataView(buf);
        const n = v.getUint16(0, true);
        let o = 2 + n * 4;
        for (let i = 0; i < n; i++) {
          const len = v.getUint16(4 + i * 4, true);
          raw.set(String.fromCharCode(v.getUint16(2 + i * 4, true)), new Uint8Array(buf, o, len));
          o += len;
        }
        loaded.add(name);
      })
      .catch((e) => {
        packs.delete(name);
        throw e;
      });
    packs.set(name, p);
  }
  return p;
}

const isKanji = (c: number) => (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf);

function packOf(ch: string): string | null {
  const c = ch.charCodeAt(0);
  if (!isKanji(c)) return c < 0x3400 || c >= 0xff00 ? "base" : null;
  if (!index) return null;
  const i = index.common.indexOf(ch);
  if (i >= 0) return `c${i >> 8}`;
  let k = -1;
  while (k + 1 < index.rest.length && index.rest[k + 1] <= c) k++;
  return k >= 0 ? `r${k}` : null;
}

/** 全角英数と半角かなを、書き順データのある字にそろえる */
export function normalize(text: string): string {
  return text.normalize("NFC").replace(/[！-～]/g, (c) => {
    const h = String.fromCharCode(c.charCodeAt(0) - 0xfee0);
    return /[A-Za-z0-9!?.,:;]/.test(h) ? h : c;
  }).replace(/[｡-ﾟ]+/g, (s) => s.normalize("NFKC"));
}

/** その文章を書くのに要る字をそろえる。読めないものは無かったことにして、書けるものから書く */
export async function loadGlyphs(text: string): Promise<void> {
  const chars = new Set(normalize(text));
  if ([...chars].some((c) => isKanji(c.charCodeAt(0)))) await loadIndex().catch(() => {});
  const need = new Set<string>();
  for (const ch of chars) {
    if (raw.has(ch) || symbolStrokes(ch)) continue;
    const p = packOf(ch);
    if (p) need.add(p);
  }
  await Promise.all([...need].map((n) => loadPack(n).catch(() => {})));
}

/** すでに手もとにあって、待たずに書けるか */
export function glyphReady(ch: string): boolean {
  if (raw.has(ch) || symbolStrokes(ch)) return true;
  if (ch.length > 1) return true;
  if (isKanji(ch.charCodeAt(0)) && !index) return false;
  const p = packOf(ch);
  return p === null || loaded.has(p);
}

/** 書きはじめて待たされないように、よく使う字を先に取っておく */
export function prefetchCommon(): void {
  for (const n of ["base", "c0", "c1"]) void loadPack(n).catch(() => {});
  void loadIndex().catch(() => {});
}

function resample(p: number[]): Float32Array {
  let total = 0;
  for (let i = 2; i < p.length; i += 2) total += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  const n = Math.max(2, Math.round(total / STEP) + 1);
  const out = new Float32Array(n * 2);
  let seg = 2, acc = 0;
  for (let k = 0; k < n; k++) {
    const want = (total * k) / (n - 1);
    let len = Math.hypot(p[seg] - p[seg - 2], p[seg + 1] - p[seg - 1]);
    while (seg < p.length - 2 && acc + len < want) {
      acc += len;
      seg += 2;
      len = Math.hypot(p[seg] - p[seg - 2], p[seg + 1] - p[seg - 1]);
    }
    const t = len > 0 ? Math.min(1, (want - acc) / len) : 0;
    out[k * 2] = p[seg - 2] + (p[seg] - p[seg - 2]) * t;
    out[k * 2 + 1] = p[seg - 1] + (p[seg + 1] - p[seg - 1]) * t;
  }
  return out;
}

const em = (v: number) => (v - 54.5) / 109;

function decode(b: Uint8Array, kana: boolean): GlyphStroke[] {
  const out: GlyphStroke[] = [];
  const c = (v: number) => em((v - 12) / 2);
  let k = 1;
  for (let s = 0; s < b[0]; s++) {
    const n = b[k], style = b[k + 1];
    let x = c(b[k + 2]), y = c(b[k + 3]);
    k += 4;
    const p = [x, y];
    for (let i = 0; i < n; i++, k += 6) {
      const x1 = c(b[k]), y1 = c(b[k + 1]), x2 = c(b[k + 2]), y2 = c(b[k + 3]), x3 = c(b[k + 4]), y3 = c(b[k + 5]);
      for (let j = 1; j <= 8; j++) {
        const t = j / 8, u = 1 - t;
        p.push(
          u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
          u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        );
      }
      x = x3;
      y = y3;
    }
    const end: End = style === 1 ? "sweep" : style === 2 ? "hook" : kana && s === b[0] - 1 ? "soft" : "stop";
    out.push({ pts: resample(p), end });
  }
  return out;
}

/** 濁点は離して細く、半濁点は中の抜けた輪にする。元の骨組みのままだと、チョークの太さで 1 つの点につぶれる */
const MARK = { thin: 0.6, apart: 0.118, long: 0.125, ring: 0.066, out: 0.018 };
function spread(ch: string, s: GlyphStroke[]): void {
  const mark = ch.normalize("NFD").charCodeAt(1), n = s.length;
  if (mark === 0x3099 && n > 2) {
    const two = [s[n - 2], s[n - 1]];
    const [a, b] = two.map(({ pts: p }) => {
      const e = p.length - 2;
      return { x: (p[0] + p[e]) / 2, y: (p[1] + p[e + 1]) / 2, dx: p[e] - p[0], dy: p[e + 1] - p[1] };
    });
    const l = Math.hypot(a.dx, a.dy) || 1, ux = a.dx / l, uy = a.dy / l;
    const cx = (a.x + b.x) / 2 + MARK.out, cy = (a.y + b.y) / 2 - MARK.out;
    // 2 画の並ぶ向き。画に直角に離す
    const side = (b.x - a.x) * -uy + (b.y - a.y) * ux < 0 ? -1 : 1;
    two.forEach((k, i) => {
      const o = (i ? 0.5 : -0.5) * MARK.apart * side, h = MARK.long / 2;
      const mx = cx - uy * o, my = cy + ux * o;
      k.pts = Float32Array.from([mx - ux * h, my - uy * h, mx, my, mx + ux * h, my + uy * h]);
      k.thin = MARK.thin;
      k.end = "stop";
    });
  } else if (mark === 0x309a && n > 1) {
    const k = s[n - 1], p = k.pts;
    let x0 = 9, y0 = 9, x1 = -9, y1 = -9;
    for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
      y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
    }
    const cx = (x0 + x1) / 2 + MARK.out, cy = (y0 + y1) / 2 - MARK.out;
    k.pts = Float32Array.from({ length: 26 }, (_, i) => {
      const a = 2.6 + (Math.floor(i / 2) / 12) * Math.PI * 2;
      return i % 2 ? cy + Math.sin(a) * MARK.ring : cx + Math.cos(a) * MARK.ring;
    });
    k.thin = MARK.thin;
    k.end = "stop";
  }
}

export function glyphOf(ch: string): Glyph | null {
  const hit = ready.get(ch);
  if (hit !== undefined) return hit;
  let strokes: GlyphStroke[] | null = null;
  const b = raw.get(ch);
  if (b) {
    const code = ch.charCodeAt(0);
    strokes = decode(b, code >= 0x3041 && code <= 0x30ff);
    spread(ch, strokes);
  } else {
    const s = symbolStrokes(ch);
    if (s) strokes = s.map((r) => ({ pts: resample(r.pts.map(em)), end: "stop" }));
  }
  if (!strokes) return null;
  let left = Infinity, right = -Infinity;
  for (const s of strokes)
    for (let i = 0; i < s.pts.length; i += 2) {
      left = Math.min(left, s.pts[i]);
      right = Math.max(right, s.pts[i]);
    }
  const g = { strokes, left, right };
  ready.set(ch, g);
  return g;
}
