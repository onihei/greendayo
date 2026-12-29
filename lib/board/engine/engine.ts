import { CHALKS, type Article, type ArticleInput, type ChalkColor, type MagnetColor } from "@/types/article";
import { FIRST_BOARD, SIDES, boardBounds, boardPanels, sideIndex, type Board, type Rect4, type Side, type Smear } from "@/types/board";
import { BOARD, CAMERA, CHALK, ERASER, INVITE, LIGHT, OPEN, PACE, PEEL, SMEAR, TOUCH } from "../tuning";
import { hash, rng } from "../random";
import type { Target } from "./gl";
import { CLERK, handOf, type Hand } from "../hand";
import { smooth } from "../ease";
import { glyphReady, loadGlyphs, prefetchCommon } from "../glyphs";
import { caretAt, chalkWidth, gapAt, layoutColumn, layoutText, press, splitChars, type Ink, type TextInk } from "../layout";
import { encodeInks, encodeWipe, type Wipe } from "../strokes";
import { Camera, type Bounds, type View } from "./camera";
import { Renderer, type InkTex, type Panel, type Rect, type RGB } from "./renderer";
import { PRINT, PhotoPainter, PrintMesh, printHeight } from "./photos";
import { Segs, inkBox, inkLength, type Box } from "./ink";
import { ChalkItem, chalkRgb, wipeSegs } from "./item";
import { Haze, hazeFrom, hazeOn, toSmear, traceKey, traceOf, zigzag } from "./haze";
import { PhotoItem } from "./photo-item";
import { skyAt, type Sky } from "./light";
import { SILENT, type Sfx } from "./sfx";
import { Tray, type SlotId, type TrayLayout } from "./tray";
import { Wall } from "./wall";

export type Tool = { kind: "hand" } | { kind: "chalk"; color: ChalkColor } | { kind: "eraser" };

export type EngineEvents = {
  /** 手ぶらで書きこみに触った。null は何もない所 */
  pick(id: string | null): void;
  /** チョークで板に触った。ここから字を書く */
  write(x: number, y: number): void;
  /** 手描きが一区切りついた */
  drawn(a: ArticleInput): void;
  /** 黒板消しでこすった */
  wiped(list: { id: string; wipes: string[]; gone: boolean }[]): void;
  /** 写真が剥がれた */
  peeled(id: string): void;
  /** 書いている字が、ほかのものに重なった / 離れた */
  crowd(on: boolean): void;
  /** 写真を置く所を選んでいるときのキー。留める / やめる */
  key(what: "put" | "drop"): void;
  /** 見えかたが変わった (位置・倍率・板の広さ) */
  view(): void;
  /** 描けなくなった */
  broken(): void;
};

type Ptr = { x: number; y: number; x0: number; y0: number; t: number; type: string };
type Mode =
  | { k: "none" }
  | { k: "wait"; then: "pan" | "draw" | "peel" | "place" | "carry"; id?: string; hold?: string; at?: number }
  | { k: "pan" }
  | { k: "pinch"; d: number; mx: number; my: number }
  | { k: "draw" }
  | { k: "erase" }
  | { k: "peel"; id: string }
  | { k: "place" }
  /** 書いている字を引いて動かす */
  | { k: "carry" };

/** 枠の引き手。(x, y) はまん中 (画面の px)、on は見えているか */
/** low は、「広げる」の札を引き手より下へずらす長さ */
export type Pull = { side: Side; x: number; y: number; on: boolean; low: number };

type Caption = { text: string; from: number; to: number; caret: number; color: ChalkColor; size: number };

const segs = new Segs();
/** 焼いた字と写真のために使う GPU のメモリ。超えたら、見えていないものから手放す */
const BUDGET = 72 * 1024 * 1024;

/** 日付と日直の欄。上端から、それぞれの字のまん中までの距離 (板の px) */
const DUTY = { right: 74, w: 112, month: 26, date: 120, week: 214, top: 334, head: 378, bottom: 548 };
/** 日直の名前は、これより小さく (板の px) なるなら 2 行に分ける */
const DUTY_LEAST = 25;

/** 書きこみの少ない板にだけ、先生の字で書いてある声かけ。id の頭に ~ が付くものは、みんなの板には無い */
const GREET = {
  until: 8, hand: 75, title: "ご自由に どうぞ", big: 76, note: "どこにでも書けて\nだれでも消せます", small: 44,
  /** ほかの字とのあき。side は、左右と下に出る「広げる」の札の幅、rim は画面の端からのあき (どちらも画面の px) */
  gap: 34, side: 56, rim: 20,
  /** 舌を出したお寿司の絵 (手描きと同じ形のデータ) と、その大きさ */
  doodle: "/chalk/sushi.txt", dw: 400, dh: 290,
};
const own = (id: string) => id.startsWith("~");
type GreetSpot = NonNullable<ReturnType<BoardEngine["placeGreeting"]>>;
/** ほかの人が書き直したとき、前の字を消しはじめてから新しい字を書きはじめるまでの秒 */
const REWRITE = 0.5;
/** 書き直したか、動かしたかを見分ける */
const shapeOf = (a: Article): string => [a.left, a.top, a.width, ...(a.kind === "text" ? [a.size, a.color, a.content] : [])].join("\n");
/** はじめて来た人への、ひとことの id */
const INVITED = "~invite";

export class BoardEngine {
  readonly cam = new Camera();
  private r!: Renderer;
  private ph!: PhotoPainter;
  private tray!: Tray;
  private wall!: Wall;
  private chalks = new Map<string, ChalkItem>();
  private photos = new Map<string, PhotoItem>();
  private list: string[] = [];
  /** 書きこみの一覧と、板の広さが届いたか */
  private loaded = false;
  private known = false;
  /** 開いたとき、書きこみがそろうまで上に重ねておく、それまでの画面。k はその濃さ */
  private veil: { k: number; wait: number; step: "size" | "bake" | "fade" } | null = null;
  /** だれかが触って、見る所を決めた */
  private steered = false;
  /** 前に来たときに見せた所。書きこみが届くまで、ここを見せておく */
  lastAt: [number, number] | null = null;
  private selected: string | null = null;
  /** 「もどす」で戻すもの。書かれる動きなしで出す */
  private quiet = new Set<string>();
  /** 送ったばかりで、まだ一覧に載っていないもの */
  private mine = new Set<string>();
  /** 消したと知らせたばかりで、まだ一覧に残っているもの */
  private spent = new Set<string>();

  private board: Board = FIRST_BOARD;
  /** いま見えている板の端。広げている途中は動く */
  private edge: Rect4 = boardBounds(FIRST_BOARD);
  private edgeV: Rect4 = [0, 0, 0, 0];
  private ext: { side: Side; from: number; want: number; at: number; v: number; sx: number; sy: number; grab: number; age: number; push: number; done: ((to: number | null) => void) | null } | null = null;

  private tool: Tool = { kind: "hand" };
  private me = { id: "", name: "", hand: 1 };
  private hand: Hand = handOf(1);
  private sky: Sky = skyAt(new Date());
  /** 空を見た時刻。コマの数では数えない (描くのをやめているあいだや、端末が眠っているあいだも、日は進む) */
  private skySeen = 0;
  private beat = 0;
  clock: () => Date = () => new Date();

  private raf = 0;
  private last = 0;
  private frameNo = 0;
  private time = 0;
  private swayAge = 0;
  /** 葉の絵を描いたときの、日の向き */
  private leaned = -9;
  private idle = 0;
  private wind = 1;
  private hidden = false;
  /** 別のタブ (ページ) を見ている */
  private away = false;
  private stopped = false;
  private faults = 0;
  private reduce = false;
  sfx: Sfx = SILENT;

  private ptr = new Map<number, Ptr>();
  private mode: Mode = { k: "none" };
  private trail: { x: number; y: number; t: number }[] = [];
  private space = false;
  private penSeen = false;

  // 手描き
  private pen: { x: number; y: number; pts: number[]; w: number; p: number; seed: number; t: number; mx: number; my: number; rx: number; ry: number; len: number } | null = null;
  private sketch: { id: string; inks: Ink[]; base: InkTex; cur: InkTex; rest: number } | null = null;

  // 黒板消し
  private er: { x: number; y: number; a: number; on: number; long: number; short: number; seen: boolean } = { x: 0, y: 0, a: -0.35, on: 0, long: 0, short: 0, seen: false };
  private rub = new Map<string, { item: ChalkItem; haze: Haze; runs: number[][]; last: [number, number] | null; wet: number }>();
  /** ボタンやほかの人が消したとき、ひとりでに走る黒板消し。i は次に向かう点、mine は自分が消したもの */
  private autos: { c: ChalkItem; haze: Haze; way: Wipe; i: number; x: number; y: number; at: number; len: number; dur: number; t: number; wet: number; mine: boolean }[] = [];

  // 字を書いている途中
  private text: { x: number; y: number; wrap: number; id: string; cap: Caption; ink: TextInk; tex: InkTex | null; ghost: InkTex | null; shown: number[]; dirty: boolean; back: number; /** 書き直している書きこみ */ of: ChalkItem | null } | null = null;
  /** 書いている字が、ほかの人の字や絵、写真に重なっている */
  crowded = false;
  private caret: InkTex | null = null;
  private caretT = 0;

  // 選んだ書きこみを囲む丸
  private ring: { id: string; ink: Ink; tex: InkTex; t: number; out: boolean; x: number; y: number } | null = null;

  // 貼る前の写真
  private place: { item: PhotoItem } | null = null;

  private sys: { key: string; tex: InkTex | null; names: string[] } = { key: "", tex: null, names: [] };
  /** あいさつを、まだ書いていないか、書いたか (書かないと決めたか) */
  private greeting: "wait" | "soon" | "said" = "wait";
  /** 声かけの字の形がそろったか。読めなかったときも、あるぶんで書くので true になる */
  private penned = false;
  /** 消した跡のくもり。みんなの板に記録が載っているものと、まだ手もとだけのもの */
  private hazes = new Map<string, Haze>();
  private retired = 0;
  private dust = new Float32Array(7 * 260);
  private motes: { x: number; y: number; vx: number; vy: number; s: number; t: number; life: number; c: RGB }[] = [];
  private rnd = rng(5);
  private dpr = 1;

  constructor(private canvas: HTMLCanvasElement, private ev: EngineEvents, private newId: () => string) {
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.boot();
    this.syncBounds();
    prefetchCommon();
    void loadGlyphs(GREET.title + GREET.note + INVITE.text).then(() => {
      this.penned = true;
      this.wake();
    });
    canvas.addEventListener("webglcontextlost", this.onLost);
    canvas.addEventListener("webglcontextrestored", this.onRestored);
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointercancel", this.onCancel);
    canvas.addEventListener("pointerleave", this.onLeave);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("contextmenu", this.onMenu);
    canvas.addEventListener("touchstart", this.onTouch, { passive: false });
    canvas.addEventListener("mousedown", this.onMouse);
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKeyUp);
    document.addEventListener("visibilitychange", this.onVisible);
    // 手が止まって描くのをやめているあいだも、日ざしと壁の時計は進める
    this.beat = window.setInterval(() => {
      this.skySeen = 0;
      this.wake();
    }, LIGHT.every * 1000);
  }

  destroy(): void {
    this.stopped = true;
    clearInterval(this.beat);
    cancelAnimationFrame(this.raf);
    const c = this.canvas;
    c.removeEventListener("webglcontextlost", this.onLost);
    c.removeEventListener("webglcontextrestored", this.onRestored);
    c.removeEventListener("pointerdown", this.onDown);
    c.removeEventListener("pointermove", this.onMove);
    c.removeEventListener("pointerup", this.onUp);
    c.removeEventListener("pointercancel", this.onCancel);
    c.removeEventListener("pointerleave", this.onLeave);
    c.removeEventListener("wheel", this.onWheel);
    c.removeEventListener("contextmenu", this.onMenu);
    c.removeEventListener("touchstart", this.onTouch);
    c.removeEventListener("mousedown", this.onMouse);
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKeyUp);
    document.removeEventListener("visibilitychange", this.onVisible);
  }

  private boot(): void {
    this.r = new Renderer(this.canvas);
    this.ph = new PhotoPainter(this.r);
    const layout = this.tray?.layout ?? null;
    const redraw = () => {
      this.dirty = true;
      this.wake();
    };
    this.tray = new Tray(this.r, this.ph, redraw);
    this.tray.layout = layout;
    this.wall = new Wall(this.r, redraw);
    this.leaned = -9;
  }

  private onLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  };

  private onRestored = () => {
    // 焼いたものはすべて元のデータから作り直せる
    for (const c of this.chalks.values()) c.tex = null;
    for (const h of this.hazes.values()) h.tex = null;
    const again = (p: PhotoItem) => {
      const f = new PhotoItem(p.art, false);
      f.canvas = p.canvas;
      return f;
    };
    for (const [id, p] of this.photos) this.photos.set(id, again(p));
    if (this.place) {
      const item = again(this.place.item);
      this.hover3d(item);
      this.place = { item };
    }
    this.sys = { key: "", tex: null, names: this.sys.names };
    this.sheetTex = null;
    this.veil = null;
    this.caret = null;
    this.ring = null;
    this.sketch = null;
    if (this.text) Object.assign(this.text, { tex: null, ghost: null, dirty: true });
    this.boot();
    this.r.resize(this.cam.vw, this.cam.vh, this.dpr);
    this.wake();
  };

  // ---- 外からの操作 ----

  resize(w: number, h: number, dpr: number): void {
    const c = this.cam;
    const [x, y] = [c.x, c.y];
    c.vw = w;
    c.vh = h;
    this.screen = dpr;
    this.refine();
    c.jump({ x, y, scale: c.scale });
    this.wake();
  }

  /** 画面の細かさ (1px に何点あるか) */
  private screen = 1;
  /** 描くのが間に合わなくて、何段下げているか */
  private slack = 0;
  private refine(): void {
    const { vw, vh } = this.cam;
    // 描く画素は 600 万まで。大きな画面では少し粗くする
    const full = Math.min(this.screen, 3, Math.sqrt(6_000_000 / Math.max(1, vw * vh)));
    this.dpr = Math.max(Math.min(full, PACE.least), full * PACE.steps[this.slack][0]);
    this.r.resize(vw, vh, this.dpr);
  }

  private debt = 0;
  private good = 0;
  private retried = false;
  /** 前のコマを描くのが間に合ったか。遅れがたまったら、1 段下げる */
  private pace(gap: number): void {
    this.debt = Math.max(0, this.debt + Math.min(gap, 250) - PACE.late);
    if (this.debt >= PACE.debt) {
      this.debt = this.good = 0;
      if (this.slack === PACE.steps.length - 1) return;
      this.slack++;
    } else {
      this.good = gap < PACE.quick ? this.good + 1 : 0;
      if (this.good < PACE.again || this.retried || !this.slack) return;
      this.retried = true;
      this.slack = 0;
    }
    this.refine();
    this.dirty = true;
  }

  /** 粉受けを描く場所。DOM のボタンの位置に合わせる */
  setTray(t: TrayLayout | null): void {
    this.tray.layout = t;
    this.dirty = true;
    this.wake();
  }

  private get heldSlot(): SlotId | null {
    return this.place ? "photo" : this.tool.kind === "chalk" ? this.tool.color : this.tool.kind === "eraser" || this.autos.some((a) => a.mine) ? "eraser" : null;
  }

  setInset(i: Partial<Camera["inset"]>): void {
    Object.assign(this.cam.inset, i);
    // 書きはじめにキーボードが出て、せまくなったとき
    this.keepCaret();
    this.wake();
  }

  setMe(me: { id: string; name: string; hand: number }): void {
    this.me = me;
    this.hand = handOf(me.hand);
    if (this.text) this.text.dirty = true;
    this.wake();
  }

  setTool(t: Tool): void {
    if (this.sketch && (t.kind !== "chalk" || this.pen === null)) this.flushSketch();
    this.tool = t;
    this.er.seen = false;
    if (t.kind !== "hand") this.select(null);
    this.canvas.dataset.tool = t.kind === "chalk" ? `chalk-${t.color}` : t.kind;
    this.wake();
  }

  /** 日直の欄。最後に書いた 2 人の名前が、右から入る */
  setDuty(names: string[]): void {
    if (this.sys.names.join("\n") === names.join("\n")) return;
    this.sys = { ...this.sys, key: "", names };
    this.wake();
  }

  /** known = false は、前に来たときに覚えておいた広さ */
  setBoard(b: Board, known = true): void {
    if (known && !this.known) {
      this.freeze();
      this.known = true;
    }
    const now = Date.now();
    this.board = b;
    const old = new Set([...this.hazes].flatMap(([key, h]) => (h.kept ? [key] : [])));
    for (const s of b.smears) {
      const k = Math.min(1, 1 - (now - s.t) / (SMEAR.hours * 3600e3)), key = traceKey(s);
      if (k < 0.03) continue;
      const h = this.hazes.get(key) ?? hazeFrom(s);
      // はじめに届いたものは、いっしょに現れる
      if (!this.hazes.has(key) && (!this.loaded || this.veil)) h.fade = k;
      h.kept = true;
      h.goal = k;
      this.hazes.set(key, h);
      old.delete(key);
    }
    for (const key of old) this.hazes.get(key)!.goal = 0;
    if (!this.loaded || this.veil) this.edge = boardBounds(b);
    this.syncBounds();
    this.wake();
  }

  get bounds(): Rect4 {
    return this.edge;
  }

  private syncBounds(): void {
    const [left, top, right, bottom] = this.edge;
    this.cam.bounds = { left, top, right, bottom };
  }

  /** いちばん新しい書きこみのまん中 */
  private get newest(): [number, number] | null {
    const b = this.list.map((id) => this.boxOf(id)).filter((v): v is Box => v !== null).at(-1);
    return b ? [b.x + b.w / 2, b.y + b.h / 2] : null;
  }

  /** はじめて見せる所。板の高さが収まる倍率で、いちばん新しい書きこみのあたり。これからあいさつを書くなら、それも切れずに見せる */
  private opening(): { view: View; spot: GreetSpot | null } {
    const c = this.cam, [l, t, r, b] = this.edge;
    const scale = Math.min(CAMERA.open[1], c.fitScale < CAMERA.whole ? CAMERA.open[0] : c.fitScale);
    const at = this.newest ?? (this.loaded ? null : this.lastAt);
    // 左右の枠まで入る画面なら、まん中に置いて両はしを見せる
    const wide = (r - l + BOARD.frame * 2) * scale <= c.vw - c.inset.left - c.inset.right;
    const view = c.clampView({ x: at && !wide ? at[0] : (l + r) / 2, y: at && c.fitScale < scale ? at[1] : (t + b) / 2, scale });
    return (this.greetable && this.greetNear(view)) || { view, spot: null };
  }

  openView(): void {
    const { view, spot } = this.opening();
    this.greetSpot = spot;
    this.cam.jump(view);
    this.ev.view();
  }

  /** 次に開いたとき、はじめに見せる所 */
  get home(): [number, number] {
    const { x, y } = this.opening().view;
    return [x, y];
  }

  /** 四角がまるごと見えるように、いちばん少なくずらした見え方。大きすぎて入らない向きは、まん中を合わせる */
  private bring(v: View, b: Box): View {
    const [l, t, r, d] = this.sight(v), m = GREET.rim / v.scale;
    const push = (from: number, to: number, a: number, z: number) =>
      z - a > to - from - 2 * m ? (a + z - from - to) / 2 : a < from + m ? a - from - m : z > to - m ? z - to + m : 0;
    return this.cam.clampView({ x: v.x + push(l, r, b.x, b.x + b.w), y: v.y + push(t, d, b.y, b.y + b.h), scale: v.scale });
  }

  /** 書きこみが届きはじめたら、それまでの画面を写しとって上に重ね、そのうしろで字と写真をそろえる */
  private freeze(): void {
    if (this.veil || this.cam.vw <= 1) return;
    this.draw();
    this.r.snap();
    this.veil = { k: 1, wait: 0, step: "size" };
    this.wake();
  }

  /** そろったら、写しを溶かして消す。1 つずつ現れたり、見ている所が飛んだりするのを見せない */
  private unfreeze(dt: number): boolean {
    const v = this.veil;
    if (!v) return false;
    v.wait += dt;
    if (v.step !== "fade") for (const p of this.photos.values()) if (p.img) p.dev = 1;
    if (v.step === "size") {
      // 字の大きさが決まってから、見せる所を決める
      const sized = this.known && this.sheetTex && this.sys.tex && this.shaped;
      if (!sized && v.wait < OPEN.wait) return true;
      if (!this.steered) this.openView();
      v.step = "bake";
      v.wait = 0;
    } else if (v.step === "bake") {
      const baked = [...this.ordered()].every((c) => c.tex) && [...this.photos.values()].every((p) => p.img || p.faded || !this.near(p));
      if (baked || v.wait > OPEN.photo) v.step = "fade";
    } else if ((v.k -= dt / OPEN.fade) <= 0) {
      this.veil = null;
      this.r.unsnap();
    }
    return true;
  }

  boxOf(id: string): Box | null {
    const c = this.chalks.get(id);
    // データが壊れていて大きさの出ないものは、無いものとして扱う
    if (c && !Number.isFinite(c.box.x + c.box.y + c.box.w + c.box.h)) return null;
    if (c) return { x: c.x + c.box.x, y: c.y + c.box.y, w: c.box.w, h: c.box.h };
    const p = this.photos.get(id);
    if (p) return { x: p.art.left, y: p.art.top, w: p.art.width, h: p.h };
    return null;
  }

  /** 書きこみの、画面の上での四角 */
  screenBox(id: string): Box | null {
    const b = this.boxOf(id);
    if (!b) return null;
    const [x, y] = this.cam.toScreen(b.x, b.y);
    return { x, y, w: b.w * this.cam.scale, h: b.h * this.cam.scale };
  }

  focus(id: string): void {
    const b = this.boxOf(id);
    if (!b) return;
    const c = this.cam;
    const w = c.vw - c.inset.left - c.inset.right, h = c.vh - c.inset.top - c.inset.bottom;
    const s = Math.min(1.8, Math.max(c.scale, Math.min((w * 0.72) / b.w, (h * 0.6) / b.h)));
    c.flyTo({ x: b.x + b.w / 2, y: b.y + b.h / 2 + (c.inset.bottom - c.inset.top) / 2 / s, scale: s }, 0.5);
    this.wake();
  }

  select(id: string | null): void {
    this.selected = id;
    if (this.ring && this.ring.id !== id) this.ring.out = true;
    if (id && this.chalks.has(id)) this.makeRing(id);
    this.wake();
  }

  setArticles(next: Article[]): void {
    const first = !this.loaded;
    if (first) this.freeze();
    this.loaded = true;
    const fresh = (a: Article) => !first && !this.reduce && !this.mine.has(a.id) && !this.quiet.has(a.id) && Date.now() - a.createdAt.getTime() < 60_000;
    const ids = new Set(next.map((a) => a.id));
    for (const a of next) {
      if (a.kind === "photo") {
        const cur = this.photos.get(a.id);
        if (this.spent.has(a.id)) continue;
        // 剥がれて落ちている途中でもどしたときも、新しく貼り直す
        if (!cur || cur.state === "gone" || cur.state === "fall") {
          cur?.free(this.ph, this.r);
          const p = new PhotoItem(a, !first && !this.mine.has(a.id) && !this.reduce);
          this.photos.set(a.id, p);
        } else if (cur.art.src !== a.src) {
          cur.art = a;
          cur.canvas = null;
        }
        continue;
      }
      if (this.spent.has(a.id)) continue;
      const cur = this.chalks.get(a.id);
      if (!cur || cur.leaving) {
        cur?.free(this.r);
        this.addChalk(a, fresh(a));
      } else if (this.text?.of === cur) {
        // いま書き直している
      } else if (cur.art.signature !== a.signature || (shapeOf(cur.art) !== shapeOf(a) && (this.quiet.has(a.id) || this.reduce || !this.near(cur)))) {
        // ログイン前に書いたものへ名前が入ったか、見えない所で直されたか、直したのを戻した
        this.renew(cur, a);
      } else if (shapeOf(cur.art) !== shapeOf(a)) this.rewrite(cur, a);
      else if (a.wipes.length > cur.art.wipes.length || (this.quiet.has(a.id) && a.wipes.length !== cur.art.wipes.length)) {
        // ほかの人がこすったか、こすったのを戻した
        cur.art = a;
        cur.setWipes(a.wipes);
        this.mist(cur);
        if (cur.tex) {
          this.r.clearWipe(cur.tex);
          for (const w of cur.wipes) this.r.addWipe(cur.tex, wipeSegs(w, 0, 0), w.short, 0.7);
        }
      }
    }
    for (const [id, c] of this.chalks) if (!ids.has(id) && !this.mine.has(id) && !own(id) && !c.leaving) this.leave(c);
    for (const [id, p] of this.photos)
      if (!ids.has(id) && !this.mine.has(id) && (p.state === "rest" || p.state === "enter")) p.fling();
    for (const id of ids) {
      this.mine.delete(id);
      this.quiet.delete(id);
    }
    for (const id of this.spent) if (!ids.has(id)) this.spent.delete(id);
    this.list = next.map((a) => a.id);
    this.wake();
  }

  private addChalk(a: Exclude<Article, { kind: "photo" }>, animate: boolean, wait = 0): ChalkItem {
    const item = new ChalkItem(a);
    this.chalks.set(a.id, item);
    void item.build().then(() => {
      if (animate && this.near(item)) item.startWriting(wait);
      if (this.chalks.get(a.id) === item) {
        this.mist(item);
        // だれかが書いた所に声かけがあれば、声かけのほうが場所をゆずる
        if (this.loaded && !this.veil) this.yieldTo(this.boxOf(a.id));
      }
      this.wake();
    });
    return item;
  }

  /** 新しい形ができてから、入れかえる */
  private renew(old: ChalkItem, a: Exclude<Article, { kind: "photo" }>): void {
    const item = new ChalkItem(a);
    void item.build().then(() => {
      if (this.chalks.get(a.id) !== old) return;
      old.free(this.r);
      this.chalks.set(a.id, item);
      this.mist(item);
      this.wake();
    });
  }

  /** ほかの人が書き直した。前の字を消してから、新しい字を書く */
  private rewrite(old: ChalkItem, a: Exclude<Article, { kind: "photo" }>): void {
    const h = this.hazeOf(a.id), id = `~${a.id}~${this.retired++}`;
    if (h) this.retire(h);
    old.art = { ...old.art, id };
    this.chalks.set(id, old);
    this.leave(old);
    this.addChalk(a, true, REWRITE);
  }

  private near(i: ChalkItem | PhotoItem): boolean {
    const b = this.boxOf(i.art.id);
    return !!b && this.r.sees(this.cam, [b.x, b.y, b.x + b.w, b.y + b.h]);
  }

  /** 書きこみが消える。あとに、くもりが残る。こすって消したのでなければ、黒板消しがひとりでに走る */
  private leave(c: ChalkItem, how: "rubbed" | "button" | "else" = "else"): void {
    if (c.leaving) return;
    c.leaving = true;
    if (!c.ready) return;
    const had = this.hazeOf(c.art.id);
    if (how === "rubbed") {
      had?.end(this.r);
      if (had?.tex && c.tex) {
        this.r.settle(had.tex, c.tex, c.x, c.y, c.tint);
        c.drag = 0;
      }
      return;
    }
    const way = zigzag(traceOf(c.art, c)), h = hazeOn(c, had?.runs ?? [], way.half);
    if (had) {
      had.free(this.r);
      this.hazes.delete(had.key);
    }
    this.hazes.set(h.key, h);
    if (this.reduce || !this.near(c)) {
      h.runs.push(way);
      return;
    }
    h.fade = 1;
    h.play(this.r, way);
    let len = 0;
    const p = way.pts;
    for (let i = 2; i < p.length; i += 2) len += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    c.wiping = true;
    this.autos.push({ c, haze: h, way, i: 1, x: p[0], y: p[1], at: 0, len, dur: Math.min(SMEAR.run[1], Math.max(SMEAR.run[0], len / SMEAR.speed)), t: 0, wet: 1, mine: how === "button" });
  }

  /** ひとりでに走る黒板消しを進める */
  private autoWipe(dt: number): boolean {
    if (!this.autos.length) return false;
    for (const a of this.autos) {
      // 拭いている途中で「もどす」を押したら、そこでやめる
      if (this.chalks.get(a.c.art.id) !== a.c) {
        a.t = 2;
        continue;
      }
      a.t = Math.min(1, a.t + dt / a.dur);
      if (a.at === 0) a.haze.to(this.r, a.x, a.y);
      let left = smooth(0, 1, a.t) * a.len - a.at;
      const p = a.way.pts;
      while (left > 0.01 && a.i * 2 < p.length) {
        const nx = p[a.i * 2], ny = p[a.i * 2 + 1], l = Math.hypot(nx - a.x, ny - a.y), k = l > 0 ? Math.min(1, left / l) : 1;
        const x = a.x + (nx - a.x) * k, y = a.y + (ny - a.y) * k;
        this.rubOn(a.c, a, a.x, a.y, x, y, a.way.half, a.way.short);
        if (a.mine) this.sfx.rub((l * k * this.cam.scale) / Math.max(dt, 0.001), true);
        a.x = x;
        a.y = y;
        a.at += l * k;
        left -= l * k;
        if (k === 1) a.i++;
      }
      if (a.t < 1) continue;
      a.haze.end(this.r);
      a.c.wiping = false;
      // 声かけや、書き直すために消した跡は、ゆっくり消える
      if (own(a.c.art.id)) {
        a.haze.goal = 0;
        a.haze.pace = 0.12;
      }
      if (a.haze.tex && a.c.tex) {
        this.r.settle(a.haze.tex, a.c.tex, a.c.x, a.c.y, a.c.tint);
        a.c.drag = 0;
      }
    }
    if (this.autos.some((a) => a.mine) && !this.autos.some((a) => a.mine && a.t < 1)) this.sfx.rub(0, false);
    this.autos = this.autos.filter((a) => a.t < 1);
    return true;
  }

  private hazeOf(id: string): Haze | undefined {
    for (const h of this.hazes.values()) if (h.id === id && h.goal > 0) return h;
  }

  /** くもりを、うすくして消す。同じ場所に新しいものを置けるように、鍵は空ける */
  private retire(h: Haze): void {
    this.hazes.delete(h.key);
    h.goal = 0;
    this.hazes.set(`${h.key}~${this.retired++}`, h);
  }

  /** 一部だけ消されている書きこみに、その跡を付ける */
  private mist(c: ChalkItem): void {
    const had = this.hazeOf(c.art.id);
    if (had) this.retire(had);
    if (!c.wipes.length) return;
    const h = hazeOn(c, c.wipes.map((w) => ({ ...w, pts: w.pts.map((v, i) => v + (i % 2 ? c.y : c.x)) })));
    h.fade = this.veil ? 1 : 0;
    this.hazes.set(h.key, h);
  }

  /** 消えた書きこみの跡に残す、くもりの記録 */
  smearOf(a: Article): Smear | null {
    return a.kind === "photo" ? null : toSmear(a, this.chalks.get(a.id), this.hazeOf(a.id));
  }

  /** もう見えなくしたもの。みんなの黒板から消えるまでは、一覧にあっても出さない */
  spend(id: string): void {
    this.spent.add(id);
  }

  /** 消したのを元に戻す。次に一覧が届いたら、書かれる動きなしで出す */
  bringBack(id: string): void {
    this.spent.delete(id);
    this.quiet.add(id);
    const h = this.hazeOf(id);
    if (h) this.retire(h);
  }

  /** これから送る。一覧に載るまで、手もとのものを消さずに見せておく */
  keep(id: string): void {
    this.mine.add(id);
  }

  // ---- 字 ----

  /** この文が収まる空いた所を、いま見ているあたりから近い順に探す。無ければ null */
  spotFor(text: string, size: number): { x: number; y: number } | null {
    const ink = layoutText(text, size, size * 14, this.hand);
    const at = this.roomFor(Math.max(size * 3, ink.width), ink.height, 26);
    return at && { x: at.x, y: at.y + size * 0.65 };
  }

  /** 板のうち、画面に見えている所。下の帯が出る高さは除く */
  private sight({ x, y, scale }: View = this.cam): Rect4 {
    const { inset: i, vw, vh } = this.cam, [l, t, r, b] = this.edge;
    const at = (px: number, py: number) => [x + (px - vw / 2) / scale, y + (py - vh / 2) / scale];
    const [x0, y0] = at(i.left, i.top), [x1, y1] = at(vw - i.right, vh - i.bottom - 56);
    return [Math.max(l, x0), Math.max(t, y0), Math.min(r, x1), Math.min(b, y1)];
  }

  /** 何も書かれていない所のうち、near にいちばん近い所 */
  private roomFor(w: number, h: number, gap: number, [l, t, r, b]: Rect4 = this.edge, near: { x: number; y: number } = this.cam): { x: number; y: number } | null {
    // 写真の下には、貼った人の名前がある
    const full: Box[] = this.list.map((id) => ({ b: this.boxOf(id), under: this.photos.has(id) ? PRINT.name + 10 : 0 })).flatMap(({ b: v, under }) => (v ? [{ ...v, h: v.h + under }] : []));
    // 日付と日直の欄
    full.push({ x: this.edge[2] - DUTY.right - DUTY.w / 2, y: this.edge[1], w: DUTY.right + DUTY.w / 2, h: DUTY.bottom + 30 });
    let best: { x: number; y: number } | null = null, score = Infinity;
    for (let y = t + 40; y + h < b - 24; y += 24) {
      for (let x = l + 40; x + w < r - 24; x += 24) {
        const d = Math.hypot(x + w / 2 - near.x, (y + h / 2 - near.y) * 1.4);
        if (d >= score) continue;
        if (full.some((f) => x < f.x + f.w + gap && x + w > f.x - gap && y < f.y + f.h + gap && y + h > f.y - gap)) continue;
        score = d;
        best = { x, y };
      }
    }
    return best;
  }

  // ---- 声かけ ----

  private greetSpot: GreetSpot | null = null;

  /** 書かれている字の大きさが決まっていて、空いた所を探せる */
  private get shaped(): boolean {
    return this.loaded && this.penned && this.list.every((id) => this.chalks.get(id)?.ready !== false);
  }

  /** 書きこみが少ない板なので、あいさつを書く */
  private get greetable(): boolean {
    return this.shaped && this.list.length < GREET.until;
  }

  /** 空いた所を探せて、あいさつを書くかどうかも決まった。ほかの声かけは、それから出す */
  get settled(): boolean {
    return this.shaped && !this.veil && this.greeting === "said";
  }

  /**
   * v のあたりであいさつを書く所と、それが切れずに見える見え方。左右と下の「広げる」の札に重ならない所から探し、
   * それだと新しい書きこみが画面から出てしまうときは、端まで使う
   */
  private greetNear(v: View): { view: View; spot: GreetSpot } | null {
    const [l, t, r, b] = this.edge, off = GREET.side / v.scale, at = this.newest;
    const seen = (w: View) => {
      const [x0, y0, x1, y1] = this.sight(w);
      return !at || (at[0] > x0 && at[0] < x1 && at[1] > y0 && at[1] < y1);
    };
    const all = ([[l + off, t, r - off, b - off], this.edge] as Rect4[]).flatMap((area) => this.placeGreeting(v, area) ?? []).map((spot) => ({ spot, view: this.bring(v, spot.box) }));
    // 絵も入る所、新しい書きこみも見える所の順に選ぶ
    const good = (g: (typeof all)[number]) => (g.spot.both ? 2 : 0) + (seen(g.view) ? 1 : 0);
    return all.sort((a, z) => good(z) - good(a))[0] ?? null;
  }

  /** あいさつを書く所。at は字の、both は絵も入れた左上 */
  private placeGreeting(v: View, area: Rect4) {
    const hand = handOf(GREET.hand);
    const A = layoutText(GREET.title, GREET.big, 9999, hand), B = layoutText(GREET.note, GREET.small, 9999, hand);
    const gap = 14, tw = A.width, th = A.height + gap + B.height;
    // 横に並べて収まるなら右に、せまい画面では上に、絵を添える。場所が足りなければ字だけ
    const wide = this.cam.vw / v.scale > tw + GREET.dw + 140;
    const [bw, bh] = wide ? [tw + 60 + GREET.dw, Math.max(th, GREET.dh)] : [Math.max(tw, GREET.dw), GREET.dh + 26 + th];
    const both = this.roomFor(bw, bh, GREET.gap, area, v);
    const at = both ? { x: both.x + (wide ? 0 : (bw - tw) / 2), y: both.y + (wide ? (bh - th) / 2 : GREET.dh + 26) } : this.roomFor(tw, th, GREET.gap, area, v);
    return at && { at, both, wide, bw, bh, A, B, gap, tw, box: both ? { ...both, w: bw, h: bh } : { ...at, w: tw, h: th } };
  }

  private greet(): void {
    if (this.greeting !== "wait" || !this.loaded || this.veil || !this.tray.layout) return;
    if (this.list.length >= GREET.until) {
      this.greeting = "said";
      return;
    }
    if (!this.greetable) return;
    const late = this.greetSpot ? null : this.greetNear(this.cam);
    const spot = this.greetSpot ?? late?.spot;
    this.greeting = spot ? "soon" : "said";
    if (!spot) return;
    // 字の形が遅れて届いたとき。まだ触られていなければ、書く所を見に行く
    if (late && !this.steered) {
      if (this.reduce) this.cam.jump(late.view);
      else this.cam.flyTo(late.view, 0.5);
    }
    const { at, both, wide, bw, bh, A, B, gap, tw } = spot;
    const base = { left: 0, top: 0, width: 9999, wipes: [], createdBy: "", signature: "", hand: GREET.hand, createdAt: new Date() };
    const text = (id: string, content: string, size: number, color: ChalkColor, x: number, y: number) =>
      new ChalkItem({ ...base, id, kind: "text", content, size, color, left: x, top: y });
    const items = [
      text("~1", GREET.title, GREET.big, "white", at.x, at.y),
      text("~2", GREET.note, GREET.small, "yellow", at.x + (tw - B.width) / 2, at.y + A.height + gap),
    ];
    const doodle = both
      ? fetch(GREET.doodle).then((r) => (r.ok ? r.text() : null)).catch(() => null).then((strokes) => {
        if (strokes) items.push(new ChalkItem({ ...base, id: "~3", kind: "draw", strokes, height: GREET.dh, width: GREET.dw, left: wide ? both.x + tw + 60 : both.x + (bw - GREET.dw) / 2, top: wide ? both.y + (bh - GREET.dh) / 2 : both.y }));
      })
      : Promise.resolve();
    void doodle.then(() => Promise.all(items.map((i) => i.build()))).then(() => {
      this.greeting = "said";
      if (this.stopped || this.text) return;
      let wait = 0;
      for (const i of items) {
        if (!this.reduce) {
          i.startWriting();
          // 1 つ書き終えてから、ひと息おいて次を書く
          i.write!.t = -wait;
          wait += i.write!.dur + 0.25;
        }
        this.chalks.set(i.art.id, i);
      }
      this.yieldTo(null);
      this.wake();
    });
  }

  private invitedFor = 0;
  /**
   * はじめて来た人に、見えている空いた所へ「ここに 書けます」と書いてみせる。しばらくすると拭く。
   * 見えている所に空きが無ければ false。もう触った人や、ほかの声かけが出ているときは、何もしない。settled になってから呼ぶ
   */
  invite(): boolean {
    if (this.steered || [...this.chalks.keys()].some(own)) return true;
    const L = layoutText(INVITE.text, INVITE.size, 9999, handOf(GREET.hand));
    const p = this.roomFor(L.width + 24, L.height, 26, this.sight());
    if (!p) return false;
    const item = new ChalkItem({
      id: INVITED, kind: "text", content: INVITE.text, size: INVITE.size, color: "white", left: p.x, top: p.y, width: 9999,
      wipes: [], createdBy: "", signature: "", hand: GREET.hand, createdAt: new Date(),
    });
    void item.build().then(() => {
      if (this.stopped || this.steered) return;
      if (!this.reduce) item.startWriting();
      this.chalks.set(INVITED, item);
      this.invitedFor = 0;
      this.caretT = 0;
      this.wake();
    });
    return true;
  }

  /** 声かけの字の終わりで、書くときと同じ棒を点滅させ、時間が来たら拭く */
  private linger(dt: number): void {
    const c = this.chalks.get(INVITED);
    if (!c || c.leaving || c.write) return;
    this.invitedFor += dt;
    if (!this.text) this.blink(dt);
    if (this.invitedFor > INVITE.stay) this.leave(c);
  }

  /** そこに書くものがあれば、声かけは拭いて場所をゆずる */
  private yieldTo(b: Box | null): void {
    const says = [...this.chalks.values()].filter((c) => own(c.art.id) && !c.leaving);
    if (!says.length) return;
    const hits = (f: Box | null) => !!f && says.some((c) => {
      const g = this.boxOf(c.art.id)!;
      return g.x < f.x + f.w + 12 && g.x + g.w > f.x - 12 && g.y < f.y + f.h + 12 && g.y + g.h > f.y - 12;
    });
    if (!hits(b) && this.list.length < GREET.until && !this.list.some((id) => hits(this.boxOf(id)))) return;
    for (const c of says) {
      this.leave(c);
    }
  }

  /** of を渡すと、その書きこみを書き直す。いまの字の場所と幅から始める */
  beginText(x: number, y: number, cap: Caption, of?: string): { x: number; y: number } {
    this.cancelText();
    const old = of ? this.chalks.get(of) : undefined;
    if (old?.art.kind === "text") {
      const { left, top, width, content } = old.art;
      this.text = { x: left, y: top, wrap: width, id: old.art.id, cap, ink: layoutText("", cap.size, width, this.hand), tex: null, ghost: null, shown: splitChars(content).map(() => 1), dirty: true, back: this.cam.scale, of: old };
      this.caretT = 0;
      this.keepCaret();
      this.wake();
      return { x: left, y: top };
    }
    const c = this.cam;
    const size = cap.size;
    const [l, t, r, b] = this.edge;
    // 下の端で切れないように、名前のぶんも入れて上へずらす
    const ty = Math.max(t + 8, Math.min(y - size * 0.65, b - 14 - size * 2.3));
    // 右の空きは、板の端か、写真の手前まで。せまければ左へずらす
    let room = this.roomRight(x, ty, size);
    const least = size * 6;
    if (room < least) {
      const x0 = Math.max(l + 14, x - (least - room));
      room += x - x0;
      x = x0;
    }
    // 1 行は、書くときの倍率で画面に収まる長さまで
    const see = (c.vw - c.inset.left - c.inset.right - 76) / this.writeScale(size);
    const wrap = Math.max(size * 5, Math.min(room, Math.max(see, size * 6), size * 14));
    this.text = { x, y: ty, wrap, id: this.newId(), cap, ink: layoutText("", size, wrap, this.hand), tex: null, ghost: null, shown: [], dirty: true, back: c.scale, of: null };
    this.caretT = 0;
    this.crowded = false;
    this.keepCaret();
    this.yieldTo({ x, y: ty, w: size * 4, h: size * 1.4 });
    this.wake();
    return { x, y: ty };
  }

  /** (x, y) から右へ、何にも隠れずに書ける長さ */
  private roomRight(x: number, y: number, size: number): number {
    let to = this.edge[2] - 16;
    for (const p of this.photos.values()) {
      if (p.state !== "rest") continue;
      const { left, top, width } = p.art;
      if (top < y + size * 2.4 && top + p.h > y - 6 && left + width > x && left > x) to = Math.min(to, left - CHALK.clear);
    }
    return to - x;
  }

  /** 字を書くときの倍率。小さい字ほど寄る */
  private writeScale(size: number): number {
    return Math.max(this.cam.scale, CAMERA.write * Math.sqrt(CHALK.size / Math.max(30, size)));
  }

  /** 打っている文章。from から to までは、まだ変換中の字。caret はカーソルのある所 (どれも字の番号) */
  setText(cap: Caption): void {
    const t = this.text;
    if (!t) return;
    const need = cap.text;
    t.cap = cap;
    t.dirty = true;
    this.caretT = 0;
    if (![...splitChars(need)].every(glyphReady)) void loadGlyphs(need).then(() => { if (this.text === t) { t.dirty = true; this.wake(); } });
    this.wake();
  }

  get textBox(): Box | null {
    const t = this.text;
    return t ? { x: t.x, y: t.y, w: Math.max(t.ink.width, t.cap.size), h: t.ink.height } : null;
  }

  /** 書いている字の上か。まわりに少し余裕をみる */
  private onText(x: number, y: number): boolean {
    const b = this.textBox, p = 14 / this.cam.scale;
    return !!b && !!this.text!.cap.text.trim() && x > b.x - p && y > b.y - p && x < b.x + b.w + p * 2 && y < b.y + b.h + p;
  }

  /** 書いている字の (x, y) に、いちばん近い字のあいだ。字の外なら null */
  gapOf(x: number, y: number): number | null {
    return this.onText(x, y) ? gapAt(this.text!.ink, x - this.text!.x, y - this.text!.y) : null;
  }

  /** カーソルを 1 行上か下へ動かした先。動けなければ null */
  gapBeside(dir: -1 | 1): number | null {
    const t = this.text;
    if (!t) return null;
    const at = caretAt(t.ink, t.cap.caret);
    const now = t.ink.lines.reduce((b, v, i) => (Math.abs(v.y + v.slope * at.x - at.y) < Math.abs(t.ink.lines[b].y + t.ink.lines[b].slope * at.x - at.y) ? i : b), 0);
    return t.ink.lines[now + dir] ? gapAt(t.ink, at.x, 0, now + dir) : null;
  }

  /** いま書いている字が、ほかのものに重なっているか */
  private overlaps(): boolean {
    const t = this.text;
    if (!t) return false;
    const near: ChalkItem[] = [], b = this.textBox!;
    for (const id of this.list) {
      const v = this.boxOf(id);
      if (!v || t.of?.art.id === id || v.x > b.x + b.w || v.y > b.y + b.h || v.x + v.w < b.x || v.y + v.h < b.y) continue;
      const p = this.photos.get(id);
      if (p) {
        if (p.state === "rest" && t.ink.chars.some((c) => p.inside(t.x + c.box.x + c.box.w / 2, t.y + c.box.y, t.cap.size * 0.2))) return true;
      } else if (this.chalks.get(id)?.ready && !this.chalks.get(id)!.leaving) near.push(this.chalks.get(id)!);
    }
    return near.some((n) => t.ink.chars.some((c) => (c.stamp || c.inks.length > 0) && n.distance(t.x + c.box.x + c.box.w / 2, t.y + c.box.y) < t.cap.size * 0.42));
  }

  /** 書き終えて、板に残す形にする */
  finishText(): ArticleInput | null {
    const t = this.text;
    if (!t) return null;
    const content = t.cap.text.replace(/\s+$/, "");
    if (!content.trim()) {
      this.cancelText();
      return null;
    }
    const a: ArticleInput = {
      id: t.id, kind: "text", content, color: t.cap.color, size: t.cap.size,
      left: Math.round(t.x), top: Math.round(t.y), width: Math.round(t.wrap),
      wipes: [], createdBy: this.me.id, signature: this.me.name, hand: this.me.hand,
    };
    this.adopt(a, () => this.cancelText(t));
    this.zoomBack(t.back);
    return a;
  }

  cancelText(only?: object): void {
    const t = this.text;
    if (!t || (only && only !== t)) return;
    this.crowded = false;
    this.r.freeInk(t.tex);
    this.r.freeInk(t.ghost);
    this.text = null;
    if (!only) this.zoomBack(t.back);
    this.wake();
  }

  /** 書くために寄ったぶんを、元の倍率へ戻す */
  private zoomBack(scale: number): void {
    const c = this.cam;
    if (scale < c.scale * 0.97 && !this.ptr.size) c.flyTo({ x: c.x, y: c.y, scale }, CAMERA.back);
  }

  /** 送ったものを、サーバの返事を待たずに板へ出す */
  private adopt(a: ArticleInput, then: () => void): void {
    this.mine.add(a.id);
    const art = { ...a, createdAt: new Date() } as Article;
    if (art.kind === "photo") return;
    const item = new ChalkItem(art);
    void item.build().then(() => {
      this.chalks.get(a.id)?.free(this.r);
      this.chalks.set(a.id, item);
      if (!this.list.includes(a.id)) this.list = [...this.list, a.id];
      this.yieldTo(null);
      then();
      this.wake();
    });
  }

  /** 残さないことになった写真を、手もとから消す */
  forget(id: string): void {
    this.mine.delete(id);
    this.photos.get(id)?.free(this.ph, this.r);
    this.photos.delete(id);
    this.wake();
  }

  private keepCaret(): void {
    const t = this.text;
    if (!t) return;
    if (this.mode.k === "carry") return;
    const c = this.cam, at = caretAt(t.ink, t.cap.caret);
    const cx = t.x + at.x, cy = t.y + at.y;
    const s = this.writeScale(t.cap.size);
    const l = c.inset.left + 28, r = c.vw - c.inset.right - 40;
    // 電話を横に持つと、キーボードの上には 1〜2 行ぶんしか残らない。上下の余白も、そのぶん詰める
    const free = c.vh - c.inset.top - c.inset.bottom;
    const top = c.inset.top + Math.min(46, free * 0.3), bot = c.vh - c.inset.bottom - Math.min(100, free * 0.4);
    // いまの場所のままで見えるなら動かさない
    let sx = (cx - c.x) * s + c.vw / 2, sy = (cy - c.y) * s + c.vh / 2;
    const x0 = (t.x - c.x) * s + c.vw / 2;
    let dx = 0, dy = 0;
    if (sx > r) dx = sx - r;
    if (x0 - dx < l) dx = x0 - l;
    sx -= dx;
    if (sx > r) dx += sx - r;
    if (sy < top) dy = sy - top;
    if (sy > bot) dy = sy - bot;
    sy -= dy;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(s - c.scale) < 0.01) return;
    c.flyTo({ x: c.x + dx / s, y: c.y + dy / s, scale: s }, 0.28, undefined, true);
  }

  // ---- 写真 ----

  beginPlace(src: HTMLCanvasElement, ratio: number, magnet: MagnetColor, back?: { left: number; top: number; angle: number }): void {
    this.cancelPlace();
    const c = this.cam;
    let [x, y] = c.toWorld((c.inset.left + c.vw - c.inset.right) / 2, (c.inset.top + c.vh - c.inset.bottom) / 2);
    const w = Math.round(Math.min(230, Math.max(150, 200 / Math.sqrt(ratio))));
    const h = printHeight(w, ratio);
    // 見えている所に空きがあれば、そこへ出す。人の書いたものの上には、なるべく重ねない
    const at = this.roomFor(w, h, 14);
    if (at) {
      const [x0, y0] = c.toScreen(at.x, at.y), [x1, y1] = c.toScreen(at.x + w, at.y + h);
      if (x0 > c.inset.left && y0 > c.inset.top && x1 < c.vw - c.inset.right && y1 < c.vh - c.inset.bottom - 56) [x, y] = [at.x + w / 2, at.y + h / 2];
    }
    // 送れなかった写真は、置いた所に戻す
    if (back) [x, y] = [back.left + w / 2, back.top + h / 2];
    const angle = back?.angle ?? (this.rnd() - 0.5) * 0.11;
    const item = new PhotoItem({
      id: this.newId(), kind: "photo", src: "", ratio, width: w, angle, magnet, left: x - w / 2, top: y - h / 2,
      createdAt: new Date(), createdBy: this.me.id, signature: this.me.name, hand: this.me.hand,
    }, false);
    item.canvas = src;
    this.hover3d(item);
    this.place = { item };
    this.wake();
  }

  /** まだ留めていない写真は、板から少し浮かせる */
  private hover3d(item: PhotoItem): void {
    item.lift = 46;
    for (const m of item.magnets) m.fade = 0;
    item.dev = 1;
  }

  get placing(): Box | null {
    const p = this.place?.item;
    if (!p) return null;
    const [x, y] = this.cam.toScreen(p.sheet.x - p.sheet.w / 2, p.sheet.y - p.sheet.h / 2);
    return { x, y, w: p.sheet.w * this.cam.scale, h: p.sheet.h * this.cam.scale };
  }

  /** いまの場所に留める。src はあとから入れる */
  finishPlace(): Extract<ArticleInput, { kind: "photo" }> | null {
    const p = this.place;
    if (!p) return null;
    const { createdAt: _t, ...a } = p.item.art;
    this.place = null;
    this.mine.add(a.id);
    const fixed = new PhotoItem({ ...p.item.art, left: Math.round(a.left), top: Math.round(a.top) }, true);
    fixed.lift = 46;
    fixed.inherit(p.item);
    p.item.free(this.ph, this.r);
    this.photos.set(a.id, fixed);
    if (!this.list.includes(a.id)) this.list = [...this.list, a.id];
    this.wake();
    return { ...a, left: Math.round(a.left), top: Math.round(a.top) };
  }

  cancelPlace(): void {
    this.place?.item.free(this.ph, this.r);
    this.place = null;
    this.wake();
  }

  /** ボタンから剥がす */
  peel(id: string): void {
    const p = this.photos.get(id);
    if (!p || p.sheet.detached) return;
    p.fling();
    this.sfx.paper(1);
    this.spent.add(id);
    this.ev.peeled(id);
    this.wake();
  }

  /** ボタンから拭く (黒板消しでこするのが難しい人のため) */
  wipeOut(id: string): void {
    const c = this.chalks.get(id);
    if (!c) return;
    this.leave(c, "button");
    this.spent.add(id);
    this.wake();
  }

  // ---- 板を広げる ----

  beginExtend(side: Side, sx: number, sy: number): void {
    const i = sideIndex(side);
    const from = this.edge[i];
    const w = this.cam.toWorld(sx, sy)[i % 2];
    this.ext = { side, from, want: from, at: from, v: 0, sx, sy, grab: w - from, age: 0, push: 0, done: null };
    this.cam.hold();
    this.wake();
  }

  moveExtend(sx: number, sy: number): void {
    if (!this.ext) return;
    this.ext.sx = sx;
    this.ext.sy = sy;
    this.wake();
  }

  /** 手を離す。広がった端の位置か、戻したときは null を返す */
  endExtend(): Promise<number | null> {
    const e = this.ext;
    if (!e) return Promise.resolve(null);
    this.cam.release(0, 0);
    const out = e.side === "right" || e.side === "bottom" ? 1 : -1;
    e.want = e.from + out * this.panels(e);
    // 1 枚ぶんにそろえて端が画面の外へ出るときは、見ている所も付いていく
    const c = this.cam, i = sideIndex(e.side), room = 54;
    const at = i % 2 === 0 ? c.toScreen(e.want, c.y)[0] : c.toScreen(c.x, e.want)[1];
    const [lo, hi] = i % 2 === 0 ? [c.inset.left + room, c.vw - c.inset.right - room] : [c.inset.top + room, c.vh - c.inset.bottom - room];
    const over = (i >= 2 ? Math.max(0, at - hi) : Math.min(0, at - lo)) / c.scale;
    if (over) c.flyTo({ x: c.x + (i % 2 === 0 ? over : 0), y: c.y + (i % 2 ? over : 0), scale: c.scale }, 0.35, undefined, true);
    this.wake();
    return new Promise((ok) => {
      e.done = (v) => ok(v);
    });
  }

  /** いま手を離したら広がる幅。板 1 枚ぶんずつにそろえる */
  private panels(e: { side: Side; from: number; at: number }): number {
    const grown = Math.abs(e.at - e.from);
    if (grown < BOARD.least) return 0;
    const most = Math.floor((Math.abs(this.limit(e.side, e.from + (sideIndex(e.side) >= 2 ? 1e6 : -1e6)) - e.from) + 0.5) / BOARD.step);
    return Math.min(most, Math.max(1, Math.round(grown / BOARD.step))) * BOARD.step;
  }

  /** 引いているあいだの、辺と、手を離したら広がる幅 */
  get stretching(): { side: Side; by: number } | null {
    const e = this.ext;
    return e && !e.done ? { side: e.side, by: this.panels(e) } : null;
  }

  /** 枠の 4 辺の引き手。辺の、いま見えているところのまん中に付く */
  pulls(): Pull[] {
    const c = this.cam, [l, t, r, b] = this.edge, F = BOARD.frame / 2;
    const x0 = Math.max(60, c.toScreen(l, 0)[0]), x1 = Math.min(c.vw - 60, c.toScreen(r, 0)[0]);
    const y0 = Math.max(c.inset.top + 34, c.toScreen(0, t)[1]), y1 = Math.min(c.vh - c.inset.bottom - 34, c.toScreen(0, b)[1]);
    return SIDES.map((side) => {
      const i = sideIndex(side), e = this.edge[i] + (i >= 2 ? F : -F);
      if (i % 2 === 0) {
        const x = c.toScreen(e, 0)[0], y = (y0 + y1) / 2;
        // 右の札は、日直の名前にかからない所まで下げる
        const low = side === "right" ? Math.min(48, Math.max(0, c.toScreen(0, t + 24 + DUTY.bottom)[1] + 21 - y)) : 0;
        return { side, x, y, on: x > -8 && x < c.vw + 8 && y1 - y0 > 70, low };
      }
      const y = c.toScreen(0, e)[1];
      return { side, x: (x0 + x1) / 2, y, on: y > c.inset.top - 22 && y < c.vh - c.inset.bottom + 6 && x1 - x0 > 90, low: 0 };
    });
  }

  private hot: { side: Side | null; on: boolean; k: number } = { side: null, on: false, k: 0 };
  /** 引き手に触れている (null = 離れた) */
  touchPull(side: Side | null): void {
    this.hot = side ? { side, on: true, k: side === this.hot.side ? this.hot.k : 0 } : { ...this.hot, on: false };
    this.wake();
  }

  /** その辺を、あと 1 枚ぶん広げられるか */
  canExtend(side: Side): boolean {
    const [l, t, r, b] = this.edge;
    return sideIndex(side) % 2 === 0 ? r - l + BOARD.step <= BOARD.maxWidth + 1 : b - t + BOARD.step <= BOARD.maxHeight + 1;
  }

  /** ボタンやキーから、板 1 枚ぶん広げる */
  async extendOne(side: Side): Promise<number | null> {
    const i = sideIndex(side);
    const held = this.ext?.side === side ? this.ext.from : null;
    this.beginExtend(side, 0, 0);
    // 指で引くのとちがって、視点はつかんだままにしない
    this.cam.release(0, 0);
    const e = this.ext!;
    // 指で押したときは、押したはずみで少し動いていることがある
    if (held !== null) e.from = held;
    const out = side === "right" || side === "bottom" ? 1 : -1;
    e.want = this.canExtend(side) ? this.limit(side, e.from + out * BOARD.step) : e.from;
    this.wake();
    const c = this.cam;
    const [l, t, r, b] = this.edge;
    const at: Rect4 = [l, t, r, b];
    at[i] = e.want;
    c.bounds = { left: at[0], top: at[1], right: at[2], bottom: at[3] };
    c.flyTo({ x: i === 0 ? e.want : i === 2 ? e.want : c.x, y: i === 1 ? e.want : i === 3 ? e.want : c.y, scale: c.scale }, 0.7);
    return new Promise((ok) => {
      e.done = (v) => ok(v);
    });
  }

  private limit(side: Side, v: number): number {
    const i = sideIndex(side);
    const [l, t, r, b] = this.edge;
    const from = this.ext ? this.ext.from : this.edge[i];
    const room = (i % 2 === 0 ? BOARD.maxWidth - (r - l) : BOARD.maxHeight - (b - t)) + Math.abs((this.ext?.at ?? from) - from);
    const most = Math.max(0, Math.min(BOARD.once, room));
    return i >= 2 ? Math.min(from + most, Math.max(from, v)) : Math.max(from - most, Math.min(from, v));
  }

  // ---- 時計 ----

  wake = (): void => {
    this.asked = true;
    if (this.raf || this.stopped || this.hidden) return;
    this.last = performance.now();
    this.drew = false;
    this.raf = requestAnimationFrame(this.tick);
  };

  private onVisible = () => {
    this.hidden = this.away || document.hidden;
    if (!this.hidden) this.wake();
    else {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  };

  /** 別のタブを見ているあいだは止める */
  setHidden(v: boolean): void {
    this.away = v;
    if (v) this.space = false;
    this.onVisible();
  }

  private touched(): void {
    this.idle = 0;
    this.steered = true;
    if (this.veil) this.veil.step = "fade";
    this.wake();
  }

  private tick = (now: number) => {
    this.raf = 0;
    if (this.stopped || this.r.gl.isContextLost()) return;
    const gap = now - this.last, dt = Math.min(0.05, Math.max(0.001, gap / 1000));
    this.last = now;
    if (this.drew && !this.veil) this.pace(gap);
    const asked = this.asked;
    this.asked = this.beating = false;
    let busy = false, airy = false;
    try {
      busy = this.update(dt);
      // 木もれ日だけが動いているときは 30fps に落とす。書く所の棒が点滅しているだけなら、つくか消えるかしたときにだけ描く
      airy = this.breezy && this.sky.day > 0.02;
      this.swayAge += dt;
      this.drew = busy || this.dirty || (airy ? this.swayAge >= LIGHT.sway * 0.92 : asked);
      if (this.drew) this.draw();
      this.faults = 0;
    } catch (e) {
      // 1 コマしくじっただけなら続ける。続けてしくじるなら、読むだけの板に替える
      console.error(e);
      busy = ++this.faults < 5;
      if (!busy) this.ev.broken();
    }
    // 動き終わった形を描くために、次のコマも描く
    if (busy) this.asked = true;
    if ((busy || airy || this.beating) && !this.stopped && !this.hidden && !this.raf) this.raf = requestAnimationFrame(this.tick);
    this.dirty = false;
  };
  private dirty = true;
  /** すぐ前のコマで、絵を描いた */
  private drew = false;
  /** 呼ばれたか、前のコマで何かが動いていたので、次のコマは描く */
  private asked = true;
  /** 書く所の棒が点滅している。描かなくても、時計は進める */
  private beating = false;

  /** 葉が風に揺れている */
  private get breezy(): boolean {
    return !this.reduce && this.wind > 0.004;
  }

  private get caretOn(): boolean {
    return this.caretT % 1.06 < 0.62;
  }

  private blink(dt: number): void {
    const on = this.caretOn;
    this.caretT += dt;
    if (this.caretOn !== on) this.dirty = true;
    this.beating = true;
  }

  private update(dt: number): boolean {
    let busy = this.ptr.size > 0;
    const m = this.mode;
    if (m.k === "wait" && m.hold && this.ptr.size === 1) {
      m.at = (m.at ?? 0) + dt;
      if (m.at >= PEEL.hold) this.pickUp(m.hold, [...this.ptr.values()][0]);
    }
    this.time += dt * this.wind;
    this.idle += dt;
    const calm = this.idle > LIGHT.rest ? 0 : 1;
    this.wind = PACE.steps[this.slack][1] ? this.wind + (calm - this.wind) * Math.min(1, dt / 1.2) : 0;
    if (Date.now() - this.skySeen > LIGHT.every * 1000) {
      this.sky = skyAt(this.clock());
      this.skySeen = Date.now();
      this.dirty = true;
    }
    if (this.cam.update(dt)) {
      busy = true;
      this.moved = true;
    }
    if (this.stretch(dt)) busy = true;
    const { hot } = this;
    if (hot.k !== (hot.on ? 1 : 0)) {
      hot.k = Math.min(1, Math.max(0, hot.k + (hot.on ? dt : -dt) / 0.12));
      busy = true;
    }
    if (this.unfreeze(dt)) busy = true;
    if (this.greeting === "wait") this.greet();
    this.linger(dt);

    if (this.autoWipe(dt)) busy = true;
    const floor = this.cam.toWorld(0, this.cam.vh)[1] + 60;
    for (const [id, c] of this.chalks) {
      if (c.write && c.tex) {
        c.advance(this.r, dt);
        if (c.tip) this.crumble(c.x + c.tip[0], c.y + c.tip[1], c.tint, dt * 26);
        busy = true;
      }
      if (c.leaving) {
        if (!c.tick(dt)) {
          c.free(this.r);
          this.chalks.delete(id);
        }
        busy = true;
      }
    }
    for (const [id, p] of this.photos) {
      if (p.tick(dt, floor)) busy = true;
      if (p.clicked) {
        p.clicked = false;
        this.sfx.magnet();
      }
      if (p.state === "held") {
        this.sfx.paper(Math.min(1, p.sheet.strain / PEEL.pull));
        const g = this.mode.k === "peel" && this.mode.id === id ? [...this.ptr.values()][0] : null;
        const far = g ? Math.hypot(g.x - g.x0, g.y - g.y0) : 0;
        if (!p.sheet.detached && p.slipOut(far > PEEL.travel)) {
          p.sheet.push(0, 0, 160);
          this.sfx.flap();
        }
      }
      if (p.state === "gone") {
        p.free(this.ph, this.r);
        this.photos.delete(id);
      }
    }
    if (this.place) this.place.item.tick(dt, Infinity);
    for (const [key, h] of this.hazes) {
      if (h.fade === h.goal) {
        if (h.goal) continue;
        h.free(this.r);
        this.hazes.delete(key);
      }
      const k = (dt * h.pace) / ERASER.fade;
      h.fade = h.goal > h.fade ? Math.min(h.goal, h.fade + k) : Math.max(h.goal, h.fade - k);
      busy = true;
    }

    if (this.sketch && !this.pen) {
      this.sketch.rest += dt;
      if (this.sketch.rest > CHALK.commit) this.flushSketch();
      busy = true;
    }
    if (this.text) {
      if (this.typeset(dt)) busy = true;
      this.blink(dt);
    }
    if (this.ring) {
      const k = this.ring;
      k.t = Math.max(0, Math.min(1, k.t + (k.out ? -dt / 0.16 : dt / 0.34)));
      if (k.out && k.t <= 0) {
        this.r.freeInk(k.tex);
        this.ring = null;
      }
      if (k.t < 1) busy = true;
    }
    if (this.tool.kind === "eraser" && this.er.on !== (this.mode.k === "erase" ? 1 : 0)) {
      const goal = this.mode.k === "erase" ? 1 : 0;
      this.er.on += (goal - this.er.on) * Math.min(1, dt / 0.05);
      if (Math.abs(goal - this.er.on) < 0.01) this.er.on = goal;
      busy = true;
    }
    if (this.blow(dt)) busy = true;
    if (this.tray.tick(dt, this.heldSlot)) busy = true;
    if (this.moved) {
      this.moved = false;
      this.ev.view();
    }
    return busy;
  }
  private moved = false;

  /** 板の端を、広げた所まで動かす。重い引き戸を引くように、少し遅れて付いてくる */
  private stretch(dt: number): boolean {
    const goal = boardBounds(this.board);
    const e = this.ext;
    let busy = false;
    if (e) {
      const i = sideIndex(e.side);
      if (!e.done) {
        // 画面の端まで引いたら、板のほうを送る
        const p = i % 2 === 0 ? e.sx : e.sy;
        const lo = (i % 2 === 0 ? this.cam.inset.left : this.cam.inset.top) + 54;
        const hi = i % 2 === 0 ? this.cam.vw - this.cam.inset.right - 54 : this.cam.vh - this.cam.inset.bottom - 54;
        const push = i >= 2 ? Math.max(0, p - hi) : Math.min(0, p - lo);
        e.age += dt;
        // 押しただけで動きださないように少し待ち、だんだん速くする
        e.push = push && e.age > BOARD.hold ? Math.min(1, e.push + dt / BOARD.pushEase) : 0;
        if (e.push && Math.abs(e.at - e.from) < BOARD.once) {
          const v = Math.max(-1, Math.min(1, push / 54)) * e.push * BOARD.push * dt / this.cam.scale;
          if (i % 2 === 0) this.cam.x += v;
          else this.cam.y += v;
          this.moved = true;
        }
        e.want = this.limit(e.side, this.cam.toWorld(e.sx, e.sy)[i % 2] - e.grab);
      }
      const w = e.done ? 22 : 30;
      const a = w * w * (e.want - e.at) - 2 * w * e.v;
      e.v += a * dt;
      e.at += e.v * dt;
      this.sfx.slide(Math.abs(e.v) * this.cam.scale);
      this.edge[i] = e.at;
      if (e.done && Math.abs(e.want - e.at) < 0.3 && Math.abs(e.v) < 6) {
        this.edge[i] = e.want;
        const done = e.done, grew = e.want !== e.from;
        this.ext = null;
        this.sfx.slide(0);
        if (grew) {
          this.sfx.thunk();
          // 送った結果が返ってくるまで、広げた形を保つ
          this.board = { ...this.board, adds: [...this.board.adds, { side: e.side, to: e.want, by: this.me.id }] };
        }
        done(grew ? e.want : null);
      }
      busy = true;
    } else {
      for (let i = 0; i < 4; i++) {
        const d = goal[i] - this.edge[i];
        if (Math.abs(d) < 0.2 && Math.abs(this.edgeV[i]) < 4) {
          this.edge[i] = goal[i];
          this.edgeV[i] = 0;
          continue;
        }
        const w = 9;
        this.edgeV[i] += (w * w * d - 2 * w * this.edgeV[i]) * dt;
        this.edge[i] += this.edgeV[i] * dt;
        busy = true;
      }
    }
    if (busy) {
      this.syncBounds();
      this.moved = true;
    }
    return busy;
  }

  // ---- 粉 ----

  private crumble(x: number, y: number, c: RGB, n: number): void {
    if (this.reduce) return;
    let k = Math.floor(n) + (this.rnd() < n % 1 ? 1 : 0);
    while (k-- > 0 && this.motes.length < 250)
      this.motes.push({ x: x + (this.rnd() - 0.5) * 3, y: y + 1 + this.rnd() * 2, vx: (this.rnd() - 0.5) * 16, vy: 12 + this.rnd() * 26, s: 0.35 + this.rnd() * 0.6, t: 0, life: 0.5 + this.rnd() * 0.7, c });
  }

  private blow(dt: number): boolean {
    if (!this.motes.length) return false;
    for (const m of this.motes) {
      m.t += dt;
      m.vy += 210 * dt;
      const k = Math.exp(-dt * 3.2);
      m.vx *= k;
      m.vy *= k;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
    }
    this.motes = this.motes.filter((m) => m.t < m.life);
    return true;
  }

  // ---- 字を打つ ----

  /** 打った字を、1 画ずつ書いていく。見た目が変わったら true */
  private typeset(dt: number): boolean {
    const t = this.text!;
    const cap = t.cap;
    if (t.dirty) {
      t.dirty = false;
      const old = t.ink.chars;
      t.ink = layoutText(cap.text, cap.size, t.wrap, this.hand, hash(t.id));
      const now = t.ink.chars, was = t.shown;
      if (old.length) {
        // 前からあって場所も変わらない字は、書き終わったままにする
        let same = 0;
        while (same < old.length && same < now.length && old[same].box.ch === now[same].box.ch && old[same].box.x === now[same].box.x && old[same].box.y === now[same].box.y) same++;
        // 途中に字を入れたり消したりしたときは、うしろの字は書き直さずに、ずれるだけ
        let tail = 0;
        const least = Math.min(old.length, now.length) - same;
        while (tail < least && old[old.length - 1 - tail].box.ch === now[now.length - 1 - tail].box.ch) tail++;
        t.shown = now.map((_, i) => (i < same ? was[i] ?? 0 : i >= now.length - tail ? was[i - now.length + old.length] ?? 0 : 0));
      } else t.shown = now.map((_, i) => was[i] ?? 0);
      if (this.reduce) t.shown.fill(1);
      // 行が増えて下の端に届いたら、書いたものごと上へずらす
      const over = t.y + t.ink.height + cap.size * 0.9 - (this.edge[3] - 10);
      if (over > 0) t.y = Math.max(this.edge[1] + 8, t.y - over);
      const need = { x: -20, y: -20, w: t.wrap + cap.size + 40, h: t.ink.height + cap.size + 40 };
      if (!t.tex || t.tex.box.h < need.h - cap.size || t.tex.box.w < need.w - 1) {
        this.r.freeInk(t.tex);
        this.r.freeInk(t.ghost);
        t.tex = this.r.createInk(need, 2, true);
        t.ghost = this.r.createInk(need, 1.5, true);
      }
      this.keepCaret();
      this.redraw = true;
      const full = this.overlaps();
      if (full !== this.crowded) {
        this.crowded = full;
        this.ev.crowd(full);
      }
    }
    // 変換中の字は、まだ書かない
    const soft = (i: number) => t.ink.chars[i].box.at >= cap.from && t.ink.chars[i].box.at < cap.to;
    let budget = dt;
    let wrote = false;
    for (let i = 0; i < t.ink.chars.length && budget > 1e-4; i++) {
      if (t.shown[i] >= 1 || soft(i)) continue;
      const c = t.ink.chars[i];
      const time = Math.max(0.05, c.inks.length * CHALK.strokeTime);
      // 溜まっているほど急いで書く
      const waiting = t.shown.filter((v, j) => j >= i && v < 1 && !soft(j)).length;
      const rate = 1 + Math.max(0, waiting - 1) * 0.8;
      const before = t.shown[i];
      t.shown[i] = Math.min(1, before + (budget * rate) / time);
      budget -= ((t.shown[i] - before) * time) / rate;
      const n = c.inks.length;
      for (let k = Math.floor(before * n); k < Math.floor(t.shown[i] * n) || (before === 0 && k === 0 && n > 0); k++) {
        this.sfx.tap(0.5 + this.rnd() * 0.3);
        const s = c.inks[Math.min(k, n - 1)].pts;
        this.crumble(t.x + s[0], t.y + s[1], chalkRgb(CHALKS.indexOf(cap.color)), 1.4);
        break;
      }
      wrote = true;
    }
    if (!wrote && !this.redraw) return false;
    this.redraw = false;
    const tex = t.tex!, ghost = t.ghost!;
    this.r.clearInk(tex);
    this.r.clearInk(ghost);
    segs.clear();
    // 順番の来ていない画には触らない。長さの無い線は、点になって見えてしまう
    const part = (i: number, j: number) => (soft(i) ? 0 : Math.min(1, t.shown[i] * t.ink.chars[i].inks.length - j));
    t.ink.chars.forEach((c, i) => c.inks.forEach((k, j) => {
      const u = part(i, j);
      if (u >= 0.999) segs.ink(k);
      else if (u > 0.02) segs.ink(k, 0, inkLength(k) * u);
    }));
    this.r.addInk(tex, segs);
    t.ink.chars.forEach((c, i) => {
      if (c.stamp && !soft(i) && t.shown[i] > 0.3) this.r.addStamp(tex, c.stamp, chalkWidth(c.stamp.size));
    });
    // うすい下書き。なぞり終えた画から消えていく
    segs.clear();
    t.ink.chars.forEach((c, i) => c.inks.forEach((k, j) => {
      const u = part(i, j);
      if (u <= 0.02) segs.ink(k);
      else if (u < 0.999) segs.ink(k, inkLength(k) * u);
    }));
    this.r.addInk(ghost, segs);
    return true;
  }
  private redraw = false;

  // ---- 選んだものを丸で囲む ----

  private makeRing(id: string): void {
    const b = this.boxOf(id);
    if (!b || (this.ring?.id === id && !this.ring.out)) return;
    if (this.ring) this.r.freeInk(this.ring.tex);
    const q = rng(hash(id));
    const rx = b.w / 2 + 20, ry = b.h / 2 + 15;
    const n = 60;
    const pts = new Float32Array((n + 1) * 4);
    const a0 = -2.2 - q() * 0.5, turn = Math.PI * 2 + 0.42;
    const e = 2.6;
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = a0 + turn * t;
      const c = Math.cos(a), s = Math.sin(a);
      // 角の丸い四角に近い輪。書き終わりは少し外へ抜ける
      const k = Math.pow(Math.pow(Math.abs(c), e) + Math.pow(Math.abs(s), e), -1 / e) * (1 + 0.05 * Math.sin(a * 2 + q() * 0.1) + (t - 0.5) * 0.05);
      pts[i * 4] = c * k * rx;
      pts[i * 4 + 1] = s * k * ry;
    }
    let len = 0;
    for (let i = 1; i <= n; i++) len += Math.hypot(pts[i * 4] - pts[i * 4 - 4], pts[i * 4 + 1] - pts[i * 4 - 3]);
    press(pts, len, 3.4, "sweep", q);
    const ink: Ink = { pts, color: 1, seed: q() };
    const box = inkBox([ink], 10)!;
    const tex = this.r.createInk(box, Math.max(b.w, b.h) > 500 ? 1.2 : 2, true);
    segs.clear().ink(ink);
    this.r.addInk(tex, segs);
    this.ring = { id, ink, tex, t: this.reduce ? 1 : 0, out: false, x: b.x + b.w / 2, y: b.y + b.h / 2 };
    this.sfx.tap(0.6);
  }

  // ---- 描く ----

  private draw(): void {
    const { r, cam } = this;
    if (!this.frameNo++ && !this.steered) this.openView();
    // 葉が揺れていなければ、日の向きが変わったときにだけ描き直す
    if (this.sky.day > 0.02 && (this.breezy || Math.abs(this.sky.cast[0] - this.leaned) > 0.02)) {
      const g = this.reduce ? 0 : 0.1 + 0.55 * Math.pow(Math.max(0, wave(this.time / 6.5) - 0.42), 1.3);
      r.sway(this.breezy ? this.swayAge : Infinity, this.reduce ? 2 : this.time, g * this.wind, this.clock(), this.sky);
      this.leaned = this.sky.cast[0];
    }
    this.swayAge = 0;
    const cloud = 0.32 + 0.68 * smooth(0.18, 0.42, wave(this.time / 31 + 7.3));
    const b = this.cam.bounds as Bounds;
    r.relight(cam, this.sky, b, this.reduce ? 1 : cloud);

    this.system();
    this.bakeSome();

    r.begin();
    r.room(cam, b);
    this.wall.draw(cam, b, this.clock());
    r.panels(cam, b, this.panelList());
    for (const h of this.hazes.values()) if (h.tex && h.fade > 0 && this.hazy(h)) r.smear(cam, h.tex, h.fade);
    for (const p of this.pulls()) if (p.on) r.pull(cam, b, ...cam.toWorld(p.x, p.y), sideIndex(p.side) % 2 === 0, p.side === this.hot.side ? this.hot.k : 0);
    const dx = this.edge[2] - DUTY.right, dy = this.edge[1] + 24;
    // 日付と日直は、書きこみといっしょに現れる
    if (this.sheetTex && this.loaded) r.paint(cam, this.sheetTex, dx - DUTY.w / 2, dy, DUTY.w, DUTY.bottom + 6);
    if (this.sys.tex && this.loaded) r.chalk(cam, at(this.sys.tex, dx, dy), chalkRgb(0), 0.98);

    for (const c of this.ordered()) {
      if (!c.tex) continue;
      r.chalk(cam, at(c.tex, c.x, c.y), c.tint, 1 - c.fade, 0, c.drag);
    }
    if (this.sketch) {
      r.chalk(cam, this.sketch.base, chalkRgb(0));
      if (this.pen && this.tool.kind === "chalk") r.chalk(cam, this.sketch.cur, chalkRgb(CHALKS.indexOf(this.tool.color)));
    }
    if (this.text?.tex) {
      const t = this.text;
      const rgb = chalkRgb(CHALKS.indexOf(t.cap.color));
      r.chalk(cam, at(t.tex!, t.x, t.y), rgb);
      if (t.cap.to > t.cap.from || t.shown.some((v) => v < 1)) r.chalk(cam, at(t.ghost!, t.x, t.y), rgb, 1, 1);
      const c = caretAt(t.ink, t.cap.caret), end = t.cap.caret >= t.ink.lines[t.ink.lines.length - 1].to;
      if (this.caretOn) r.chalk(cam, at(this.caretTex(), t.x + c.x + (end ? 3 : -1), t.y + c.y, t.cap.size / 36), rgb, 0.9);
    }
    const said = this.chalks.get(INVITED);
    if (said && !said.leaving && !said.write && this.caretOn)
      r.chalk(cam, at(this.caretTex(), said.x + said.box.x + said.box.w + 12, said.y + INVITE.size * 0.72, INVITE.size / 36), said.tint, 0.9);
    if (this.ring) {
      const k = this.ring;
      if (!k.out && k.t < 1) {
        r.clearInk(k.tex);
        segs.clear().ink(k.ink, 0, inkLength(k.ink) * ease(k.t));
        r.addInk(k.tex, segs);
        r.begin();
      }
      r.chalk(cam, at(k.tex, k.x, k.y), chalkRgb(1), k.out ? k.t : 1);
    }

    const lifted = this.drawPhotos();
    if (this.motes.length) {
      const d = this.dust;
      let n = 0;
      for (const m of this.motes) {
        const o = n * 7, f = 1 - m.t / m.life;
        d[o] = m.x; d[o + 1] = m.y; d[o + 2] = m.s; d[o + 3] = f * 0.75;
        d[o + 4] = m.c[0]; d[o + 5] = m.c[1]; d[o + 6] = m.c[2];
        n++;
      }
      r.dust(cam, d, n);
    }
    this.tray.draw();
    // 板から浮いた紙は、枠や粉受けより手前にある
    for (const p of lifted) this.drawLifted(p);
    for (const a of this.autos) if (a.mine) this.ph.eraser(cam, { x: a.x, y: a.y, a: a.haze.angle, long: a.way.half * 1.04, short: a.way.short, z: 0 }, smooth(0, 0.16, a.t) * smooth(1, 0.86, a.t));
    if (this.tool.kind === "eraser" && this.er.seen) this.ph.eraser(cam, { x: this.er.x, y: this.er.y, a: this.er.a, long: this.er.long / 2, short: this.er.short / 2, z: 7 * (1 - this.er.on) });
    if (this.veil) r.overlay(this.veil.k);
    // はじめの 1 コマを描いたら、うすく現れる (app/globals.css)
    if (this.frameNo === 1) this.canvas.dataset.lit = "";
  }

  private *ordered(): Iterable<ChalkItem> {
    for (const id of this.list) {
      const c = this.chalks.get(id);
      if (c && this.shows(c)) yield c;
    }
    const known = new Set(this.list);
    for (const [id, c] of this.chalks) if (!known.has(id) && this.shows(c)) yield c;
  }

  private shows(c: ChalkItem): boolean {
    return c.ready && this.text?.of !== c && this.r.sees(this.cam, [c.x + c.box.x, c.y + c.box.y, c.x + c.box.x + c.box.w, c.y + c.box.y + c.box.h], 24);
  }

  private hazy(h: Haze): boolean {
    return this.r.sees(this.cam, [h.box.x, h.box.y, h.box.x + h.box.w, h.box.y + h.box.h]);
  }

  /** 見えるものから焼く。1 コマに焼くのは少しずつにして、動きを止めない */
  private bakeSome(): void {
    let puffs = this.veil ? 24 : 2, kept = 0;
    for (const h of this.hazes.values()) {
      if (this.hazy(h)) {
        kept++;
        if (h.tex) continue;
        if (puffs-- > 0) h.bake(this.r);
        else this.wakeSoon();
      } else if (h.tex && h.still && kept++ > 12) h.free(this.r);
    }
    let left = this.veil ? 40 : 5;
    for (const c of this.ordered()) {
      c.used = this.frameNo;
      if (c.tex) continue;
      if (left-- <= 0) {
        this.wakeSoon();
        break;
      }
      c.bake(this.r);
      // 絵ができて、はじめて書きはじめられる。日の動かない夜は、ここで呼ばないと最初の 1 画も出ないまま止まる
      if (c.write) this.wakeSoon();
    }
    let bytes = 0;
    for (const c of this.chalks.values()) if (c.tex) bytes += this.r.inkBytes(c.tex);
    if (bytes > BUDGET) {
      const old = [...this.chalks.values()].filter((c) => c.tex && !c.write && c.used < this.frameNo).sort((a, b) => a.used - b.used);
      for (const c of old) {
        if (bytes < BUDGET * 0.7) break;
        bytes -= this.r.inkBytes(c.tex!);
        c.free(this.r);
      }
    }
  }

  private wakeSoon(): void {
    queueMicrotask(this.wake);
    this.dirty = true;
  }

  private panelList(): Panel[] {
    const out: Panel[] = boardPanels(this.board).map((p, i) => ({ rect: p.rect as Rect, seed: 0.13 + i * 0.37, fresh: i === 0 ? 0 : Math.min(1, 0.35 + i * 0.12), side: p.side }));
    const goal = boardBounds(this.board);
    // 引き出している途中の板は、端に付いて動く
    for (let i = 0; i < 4; i++) {
      if (Math.abs(goal[i] - this.edge[i]) < 0.01) continue;
      const grown = i >= 2 ? this.edge[i] > goal[i] : this.edge[i] < goal[i];
      if (grown) {
        const p: Rect4 = [...goal];
        p[(i + 2) % 4] = goal[i];
        p[i] = this.edge[i];
        out.push({ rect: p, seed: 0.13 + out.length * 0.37, fresh: Math.min(1, 0.35 + out.length * 0.12) });
      } else {
        // ほかの人が広げた板が、いま滑り出てくるところ
        const q = out[out.length - 1];
        const c: Rect4 = [...(q.rect as Rect4)];
        c[i] = this.edge[i];
        out[out.length - 1] = { ...q, rect: c };
      }
    }
    return out;
  }

  /** 板の右端の、日付と日直。「月 日 曜日 日直」は板に刷ってあり、数字と名前だけをチョークで書く */
  private system(): void {
    const d = this.clock();
    const { names } = this.sys;
    const key = `${d.getMonth()}/${d.getDate()}/${names.join("/")}`;
    if (this.sys.key === key) return;
    this.sys.key = key;
    const [m, date, week] = [String(d.getMonth() + 1), String(d.getDate()), "日月火水木金土"[d.getDay()]];
    if (!this.sheetTex) void this.printSheet();
    void loadGlyphs(`${m}${date}${week}${names.join("")}`).then(() => {
      if (this.sys.key !== key) return;
      const inks: Ink[] = [];
      /** まん中を (x, y) に合わせて足す */
      const put = (list: Ink[], x: number, y: number) => {
        const b = inkBox(list, 0);
        if (!b) return;
        for (const k of list) {
          for (let i = 0; i < k.pts.length; i += 4) {
            k.pts[i] += x - b.x - b.w / 2;
            k.pts[i + 1] += y - b.y - b.h / 2;
          }
          inks.push(k);
        }
      };
      const line = (t: string, size: number) => layoutText(t, size, 9999, CLERK, hash(key), undefined, 5.2).chars.flatMap((c) => c.inks);
      put(line(m, 44), 0, DUTY.month);
      put(line(date, 44), 0, DUTY.date);
      put(line(week, 42), 0, DUTY.week);
      const col = (DUTY.w - 10) / 4, room = DUTY.bottom - DUTY.head - 16, mid = (DUTY.head + DUTY.bottom) / 2;
      names.slice(0, 2).forEach((name, i) => this.dutyName(name, room, col * 2 - 8).forEach((l) => put(l.inks, (i ? -col : col) + l.x, mid)));
      this.r.freeInk(this.sys.tex);
      const tex = this.r.createInk(inkBox(inks, 12)!, 2, true);
      segs.clear();
      for (const k of inks) segs.ink(k);
      this.r.addInk(tex, segs);
      this.sys.tex = tex;
      this.dirty = true;
      this.wake();
    });
  }

  /** 日直の 1 人ぶん。縦書きにし、英字は横に倒す。字が小さくなりすぎるなら 2 行に分ける */
  private dutyName(name: string, room: number, wide: number): { inks: Ink[]; x: number }[] {
    const chars = splitChars(name), latin = /^[\x20-\x7e]+$/.test(name);
    const half = Math.ceil(chars.length / 2);
    // 英語の名前は、空きがあればそこで分ける
    const gap = latin ? chars.reduce((a, c, i) => (c === " " && Math.abs(i - half) < Math.abs(a - half) ? i : a), -99) : -99;
    const cut = gap > 0 ? gap : half;
    const parts = (n: number) => (n === 1 ? [name] : [chars.slice(0, cut).join(""), chars.slice(cut).join("").trim()]);
    const long = (t: string) => (latin ? layoutText(t, 100, 9999, CLERK).width / 100 : splitChars(t).length * 1.1);
    const fit = (n: number) => Math.min(30, (wide / n) * 0.86, room / Math.max(...parts(n).map(long)));
    const n = chars.length > 1 && fit(1) < DUTY_LEAST && fit(2) > fit(1) ? 2 : 1, size = fit(n);
    return parts(n).map((t, i) => {
      const x = n === 1 ? 0 : (i ? -1 : 1) * wide * 0.25;
      if (!latin) return { inks: layoutColumn(t, size, CLERK, 1.1), x };
      const inks = layoutText(t, size, 9999, CLERK).chars.flatMap((c) => c.inks);
      for (const k of inks) for (let j = 0; j < k.pts.length; j += 4) [k.pts[j], k.pts[j + 1]] = [-k.pts[j + 1], k.pts[j]];
      return { inks, x };
    });
  }

  private sheetTex: Target | null = null;
  private async printSheet(): Promise<void> {
    const font = getComputedStyle(this.canvas).getPropertyValue("--font-klee").trim() || "serif";
    const at = (px: number) => `600 ${px}px ${font}`;
    await document.fonts.load(at(40), "月日曜直").catch(() => []);
    if (this.stopped) return;
    this.sheetTex = this.r.printed(DUTY.w, DUTY.bottom + 6, 2, (g) => {
      const c = DUTY.w / 2;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineJoin = "round";
      // 看板屋の楷書。筆で塗ったぶん、字の線は太い
      const brush = (ch: string, x: number, y: number, px: number) => {
        g.font = at(px);
        g.lineWidth = px * 0.05;
        g.fillText(ch, x, y);
        g.strokeText(ch, x, y);
      };
      for (const [ch, y] of [["月", DUTY.month + 46], ["日", DUTY.date + 46], ["曜", DUTY.week + 45], ["日", DUTY.week + 85]] as const) brush(ch, c, y, 42);
      const y = (DUTY.top + DUTY.head) / 2 + 1;
      brush("日", c - 21, y, 35);
      brush("直", c + 21, y, 35);
      g.lineWidth = 2.6;
      g.strokeRect(5, DUTY.top, DUTY.w - 10, DUTY.bottom - DUTY.top);
      g.beginPath();
      g.moveTo(5, DUTY.head);
      g.lineTo(DUTY.w - 5, DUTY.head);
      g.moveTo(c, DUTY.head);
      g.lineTo(c, DUTY.bottom);
      g.stroke();
    }, this.sheetTex);
    this.wake();
  }

  private caretTex(): InkTex {
    if (this.caret) return this.caret;
    const n = 8;
    const pts = new Float32Array((n + 1) * 4);
    for (let i = 0; i <= n; i++) pts[i * 4 + 1] = -17 + (34 * i) / n;
    press(pts, 34, 3, "stop", rng(3));
    const ink: Ink = { pts, color: 0, seed: 0.4 };
    this.caret = this.r.createInk(inkBox([ink], 8)!, 2, true);
    segs.clear().ink(ink);
    this.r.addInk(this.caret, segs);
    this.r.begin();
    return this.caret;
  }

  /** 留まっている写真を描く。つままれている写真は、あとで手前に描くために返す */
  private drawPhotos(): PhotoItem[] {
    const { cam, ph, r } = this;
    const wake = () => {
      this.dirty = true;
      this.wake();
    };
    const top: PhotoItem[] = [];
    const ids = [...this.list.filter((i) => this.photos.has(i)), ...[...this.photos.keys()].filter((i) => !this.list.includes(i))];
    for (const id of ids) {
      const p = this.photos.get(id)!;
      const s = p.sheet;
      const pad = 60 + p.lift;
      if (p.state === "held" || p.state === "fall" || !s.asleep) {
        if (p.state !== "rest") {
          top.push(p);
          continue;
        }
      }
      if (!r.sees(cam, [p.art.left - pad, p.art.top - pad, p.art.left + s.w + pad, p.art.top + s.h + pad])) continue;
      p.used = this.frameNo;
      p.load(ph, r, Math.max(p.art.width, p.h) * cam.scale * this.dpr, wake);
      // 止まったあとも 1 度だけ作り直して、いちばん最後の形に合わせる
      const moving = !s.asleep || p.state === "enter";
      if (!p.mesh || moving || p.stale) (p.mesh ??= new PrintMesh(r.gl, s)).update(s, p.lift);
      p.stale = moving;
      this.drawName(p);
      ph.restShadow(cam, s, p.lift);
      ph.sheet(cam, s, p.mesh, p.faded ? ph.faded : p.img, p.fit, p.dev, p.imgH);
      for (const m of p.magnets) ph.magnet(cam, m);
    }
    if (this.place) {
      const p = this.place.item;
      p.load(ph, r, Math.max(p.art.width, p.h) * cam.scale * this.dpr, wake);
      p.mesh ??= new PrintMesh(r.gl, p.sheet);
      p.mesh.update(p.sheet, p.lift);
      ph.restShadow(cam, p.sheet, p.lift);
      ph.sheet(cam, p.sheet, p.mesh, p.img, p.fit, 1, p.imgH);
    }
    // 見えていない写真の絵から、使わなかった順に手放す
    let bytes = 0;
    for (const p of this.photos.values()) bytes += p.bytes;
    if (bytes > BUDGET)
      for (const p of [...this.photos.values()].filter((q) => q.img && q.used < this.frameNo && q.state === "rest").sort((a, b) => a.used - b.used)) {
        if (bytes < BUDGET * 0.7) break;
        bytes -= p.bytes;
        p.dropImage(r);
      }
    return top;
  }

  private drawName(p: PhotoItem): void {
    if (p.sig && p.nameFade > 0) this.r.chalk(this.cam, at(p.sig, ...p.nameAt), chalkRgb(0), p.nameFade);
  }

  /** つままれている写真と、落ちていく写真。抜けたマグネットは紙の下、まだ留めているものは上 */
  private drawLifted(p: PhotoItem): void {
    const { cam, ph, r } = this;
    p.used = this.frameNo;
    p.mesh ??= new PrintMesh(r.gl, p.sheet);
    p.mesh.update(p.sheet);
    this.drawName(p);
    p.magnets.forEach((m, i) => p.sheet.grips[i].off && ph.magnet(cam, m));
    ph.sheetShadow(cam, p.mesh);
    ph.sheet(cam, p.sheet, p.mesh, p.faded ? ph.faded : p.img, p.fit, p.dev, p.imgH);
    p.magnets.forEach((m, i) => p.sheet.grips[i].off || ph.magnet(cam, m));
  }

  // ---- 指 ----

  private at(e: { clientX: number; clientY: number }): [number, number] {
    const b = this.canvas.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top];
  }

  private onTouch = (e: TouchEvent) => e.preventDefault();
  /** 書いている途中に板を触っても、入力欄から手を離さない */
  private onMouse = (e: MouseEvent) => { if (this.text) e.preventDefault(); };
  private onMenu = (e: Event) => e.preventDefault();

  private onDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button === 2) return;
    this.touched();
    const [x, y] = this.at(e);
    this.ptr.set(e.pointerId, { x, y, x0: x, y0: y, t: e.timeStamp, type: e.pointerType });
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // すでに離れた指
    }
    if (e.pointerType === "pen") this.penSeen = true;
    if (this.ptr.size === 1) this.startOne(e, x, y);
    else if (this.ptr.size === 2) this.startTwo();
  };

  private startOne(e: PointerEvent, x: number, y: number): void {
    this.cam.hold();
    this.trail = [{ x, y, t: e.timeStamp }];
    const [wx, wy] = this.cam.toWorld(x, y);
    if (this.space || e.button === 1) {
      this.mode = { k: "pan" };
      return;
    }
    if (this.place) {
      const p = this.place.item;
      this.mode = p.inside(wx, wy, 14 / this.cam.scale) ? { k: "place" } : { k: "wait", then: "pan" };
      return;
    }
    if (this.text && this.onText(wx, wy)) {
      this.mode = { k: "wait", then: "carry" };
      return;
    }
    const t = this.tool;
    // ペンを使う人の指は、動かすためのもの
    const finger = this.penSeen && e.pointerType === "touch";
    if (t.kind === "chalk" && !finger) {
      this.mode = { k: "wait", then: "draw" };
      this.penDown(wx, wy, e);
      return;
    }
    if (t.kind === "eraser" && !finger) {
      this.mode = { k: "erase" };
      this.rub.clear();
      this.er.seen = true;
      this.wipeTo(wx, wy, true);
      this.sfx.rub(0, true);
      return;
    }
    const g = this.gripAt(wx, wy, e.pointerType);
    this.mode = g ? { k: "wait", then: "peel", id: g } : { k: "wait", then: "pan", hold: this.photoAt(wx, wy) ?? undefined };
  }

  /** すぐつまめる角の上なら、その写真 */
  private gripAt(x: number, y: number, type: string): string | null {
    const id = this.photoAt(x, y, 8);
    return id && this.photos.get(id)!.corner(x, y) * this.cam.scale < PEEL.grip[type === "mouse" ? 1 : 0] ? id : null;
  }

  /** そこに留まっている、いちばん上の写真 */
  private photoAt(x: number, y: number, pad = 0): string | null {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.photos.get(this.list[i]);
      if (p && p.state === "rest" && p.inside(x, y, pad / this.cam.scale)) return p.art.id;
    }
    return null;
  }

  /** 写真をつまむ */
  private pickUp(id: string, p: Ptr): void {
    const it = this.photos.get(id);
    if (!it || it.state !== "rest") return;
    const [wx, wy] = this.cam.toWorld(p.x0, p.y0);
    it.grab(wx, wy);
    this.select(null);
    this.ev.pick(null);
    this.mode = { k: "peel", id };
    this.sfx.tap(0.5);
    this.pullTo(p.x, p.y, p);
  }

  private startTwo(): void {
    const m = this.mode;
    const [a, b] = [...this.ptr.values()];
    if (m.k === "draw" || (m.k === "wait" && m.then === "draw")) {
      const young = b.t - a.t < TOUCH.pinchGrace * 1000 || Math.hypot(a.x - a.x0, a.y - a.y0) < TOUCH.pinchSlack;
      if (!young) return; // 書いている手のひらが触れただけ
      this.penCancel();
    } else if (m.k === "erase" || m.k === "peel" || m.k === "place") return;
    this.mode = { k: "pinch", d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    this.cam.hold();
  }

  private onMove = (e: PointerEvent) => {
    const [x, y] = this.at(e);
    const p = this.ptr.get(e.pointerId);
    if (!p) {
      this.hover(x, y, e);
      return;
    }
    this.touched();
    const dx = x - p.x, dy = y - p.y;
    p.x = x;
    p.y = y;
    const m = this.mode;
    if (m.k === "wait") {
      const slop = p.type === "mouse" ? TOUCH.slopMouse : TOUCH.slopFinger;
      if (m.then === "draw") this.penMove(e);
      if (Math.hypot(x - p.x0, y - p.y0) < slop) return;
      if (m.then === "peel" && m.id) this.pickUp(m.id, p);
      else if (m.then === "draw") {
        this.mode = { k: "draw" };
        this.penStart();
      } else if (m.then === "carry") {
        this.mode = { k: "carry" };
        this.carry(x - p.x0, y - p.y0);
      } else {
        this.mode = { k: "pan" };
        this.cam.drag(x - p.x0, y - p.y0);
        this.moved = true;
      }
      return;
    }
    if (m.k === "pan") {
      this.cam.drag(dx, dy);
      this.trail.push({ x, y, t: e.timeStamp });
      if (this.trail.length > 24) this.trail.shift();
      this.moved = true;
    } else if (m.k === "pinch" && this.ptr.size >= 2) {
      const [a, b] = [...this.ptr.values()];
      const d = Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      this.cam.drag(mx - m.mx, my - m.my);
      this.cam.zoomAt(mx, my, this.cam.scale * (d / m.d));
      this.mode = { k: "pinch", d, mx, my };
      this.moved = true;
    } else if (m.k === "draw") this.penMove(e);
    else if (m.k === "erase") {
      const list = "getCoalescedEvents" in e ? e.getCoalescedEvents() : [];
      for (const c of list.length ? list : [e]) {
        const [cx, cy] = this.at(c);
        const [wx, wy] = this.cam.toWorld(cx, cy);
        this.wipeTo(wx, wy, false);
      }
    } else if (m.k === "peel") this.pullTo(x, y, p);
    else if (m.k === "carry") this.carry(dx, dy);
    else if (m.k === "place") this.shift(dx, dy);
  };

  /** 貼る前の写真を、画面の px でずらす */
  private shift(dx: number, dy: number): void {
    const it = this.place?.item;
    if (!it) return;
    const k = 1 / this.cam.scale, [l, t, r, b] = this.edge;
    it.moveTo(
      Math.min(r - it.sheet.w * 0.4, Math.max(l + it.sheet.w * 0.4, it.sheet.x + dx * k)),
      Math.min(b - it.sheet.h * 0.4, Math.max(t + it.sheet.h * 0.4, it.sheet.y + dy * k)),
    );
    this.touched();
    this.ev.view();
  }

  /** 書いている字を、画面の px でずらす。板からは出さない */
  private carry(dx: number, dy: number): void {
    const t = this.text;
    if (!t) return;
    const k = 1 / this.cam.scale, [l, top, r, b] = this.edge, z = t.cap.size;
    t.x = Math.max(l + 8, Math.min(r - 14 - Math.max(t.ink.width, z), t.x + dx * k));
    t.y = Math.max(top + 8, Math.min(b - 10 - t.ink.height - z * 0.9, t.y + dy * k));
    this.caretT = 0;
    this.ev.view();
  }

  private hover(x: number, y: number, e: PointerEvent): void {
    if (e.pointerType === "touch") return;
    const [wx, wy] = this.cam.toWorld(x, y);
    if (this.tool.kind === "eraser") {
      this.er.x = wx;
      this.er.y = wy;
      this.sizeEraser();
      this.er.seen = true;
      this.touched();
    } else if (this.tool.kind === "hand") {
      const g = this.place ? null : this.gripAt(wx, wy, e.pointerType);
      const on = !g && this.hit(wx, wy) !== null;
      this.canvas.style.cursor = this.place ? "move" : g ? "grab" : on ? "pointer" : "";
    } else this.canvas.style.cursor = this.onText(wx, wy) ? "move" : "";
  }

  private onLeave = (e: PointerEvent) => {
    if (e.pointerType !== "touch" && this.mode.k === "none" && this.er.seen) {
      this.er.seen = false;
      this.wake();
    }
  };

  private onUp = (e: PointerEvent) => {
    const p = this.ptr.get(e.pointerId);
    if (!p) return;
    this.ptr.delete(e.pointerId);
    this.touched();
    const m = this.mode;
    if (m.k === "pinch") {
      const rest = [...this.ptr.values()][0];
      this.mode = rest ? { k: "pan" } : { k: "none" };
      if (rest) this.trail = [{ x: rest.x, y: rest.y, t: e.timeStamp }];
      else this.cam.release(0, 0);
      return;
    }
    if (this.ptr.size) return;
    this.mode = { k: "none" };
    if (m.k === "wait") {
      this.cam.release(0, 0);
      const [x, y] = [p.x, p.y];
      if (m.then === "draw") this.penCancel();
      if (e.timeStamp - p.t < 700) this.tap(x, y, m.then === "draw" || m.then === "carry");
    } else if (m.k === "carry") {
      this.cam.release(0, 0);
      if (this.text) this.text.dirty = true;
    } else if (m.k === "pan") {
      const t = e.timeStamp;
      const near = this.trail.filter((q) => t - q.t < CAMERA.sample * 1000 + 20);
      // 動きの知らせがまばらな端末では、最後の 2 つから速さを出す
      if (near.length < 2) near.splice(0, 1, ...this.trail.slice(-2));
      const a = near[0], b = near[near.length - 1];
      const dt = a && b ? (b.t - a.t) / 1000 : 0;
      // 止めてから離したら滑らせない
      if (dt > 0.008 && t - b.t < 60) this.cam.release((b.x - a.x) / dt, (b.y - a.y) / dt);
      else this.cam.release(0, 0);
    } else if (m.k === "draw") {
      this.cam.release(0, 0);
      this.penUp();
    } else if (m.k === "erase") {
      this.cam.release(0, 0);
      this.finishWipe();
      if (p.type === "touch") this.er.seen = false;
    } else if (m.k === "peel") {
      this.cam.release(0, 0);
      const it = this.photos.get(m.id);
      it?.drop();
      this.sfx.paper(0);
      if (it?.sheet.detached) {
        this.spent.add(m.id);
        this.ev.peeled(m.id);
      }
    } else this.cam.release(0, 0);
  };

  private onCancel = (e: PointerEvent) => {
    if (this.mode.k === "draw" || (this.mode.k === "wait" && this.mode.then === "draw")) this.penCancel();
    this.onUp(e);
  };

  private tap(x: number, y: number, chalk: boolean): void {
    const [wx, wy] = this.cam.toWorld(x, y);
    if (chalk && !this.photoAt(wx, wy)) {
      if (this.onBoard(wx, wy)) this.ev.write(wx, wy);
      return;
    }
    const id = this.hit(wx, wy);
    // 何も選んでいないときに空いた所を触ったら、そこに書きはじめる
    if (id === null && this.selected === null && this.onBoard(wx, wy) && !this.place) {
      this.ev.write(wx, wy);
      return;
    }
    this.select(id);
    this.ev.pick(id);
  }

  private onBoard(x: number, y: number): boolean {
    const [l, t, r, b] = this.edge;
    return x > l + 6 && x < r - 30 && y > t + 10 && y < b - 10;
  }

  private hit(x: number, y: number): string | null {
    const on = this.photoAt(x, y);
    if (on) return on;
    let best: string | null = null, bd = 26 / this.cam.scale;
    for (const [id, c] of this.chalks) {
      const b = this.boxOf(id);
      if (!b || c.leaving || own(id) || x < b.x - bd || y < b.y - bd || x > b.x + b.w + bd || y > b.y + b.h + bd) continue;
      const d = c.distance(x, y);
      if (d < bd) {
        bd = d;
        best = id;
      }
    }
    return best;
  }

  private pullTo(x: number, y: number, p: Ptr): void {
    if (this.mode.k !== "peel") return;
    const it = this.photos.get(this.mode.id);
    if (!it) return;
    const d = Math.hypot(x - p.x0, y - p.y0);
    const z = Math.min(PEEL.liftMax, d * PEEL.lift) + 6;
    const c = this.cam;
    const k = c.scale / (1 - (z * c.scale) / CAMERA.eye);
    it.sheet.pull(c.x + (x - c.vw / 2) / k, c.y + (y - c.vh / 2) / k, z);
  }

  // ---- チョークで描く ----

  private penDown(x: number, y: number, e: PointerEvent): void {
    this.pen = { x, y, pts: [], w: CHALK.widthRange[0] * 0.8, p: 0.9, seed: this.rnd(), t: e.timeStamp, mx: x, my: y, rx: x, ry: y, len: 0 };
  }

  /** なぞりはじめたと分かったところで、描く場所を用意する */
  private penStart(): void {
    const c = this.cam;
    const s = this.sketch;
    const [x0, y0] = c.toWorld(0, 0), [x1, y1] = c.toWorld(c.vw, c.vh);
    if (!s || s.base.box.x > x0 || s.base.box.y > y0 || s.base.box.x + s.base.box.w < x1 || s.base.box.y + s.base.box.h < y1) {
      const mx = (x1 - x0) * 0.2, my = (y1 - y0) * 0.2;
      const box = { x: x0 - mx, y: y0 - my, w: x1 - x0 + mx * 2, h: y1 - y0 + my * 2 };
      const res = Math.min(2.5, Math.max(0.8, c.scale * this.dpr * 0.9));
      const base = this.r.createInk(box, res, false), cur = this.r.createInk(box, res, true);
      if (s) {
        for (const k of s.inks) {
          segs.clear().ink(k);
          this.r.overInk(base, segs, chalkRgb(k.color));
        }
        this.r.freeInk(s.base);
        this.r.freeInk(s.cur);
        this.sketch = { ...s, base, cur };
      } else this.sketch = { id: this.newId(), inks: [], base, cur, rest: 0 };
    }
    this.sfx.tap(0.9);
    this.sfx.scratch(0, true);
  }

  private penMove(e: PointerEvent): void {
    const list = "getCoalescedEvents" in e ? e.getCoalescedEvents() : [];
    for (const c of list.length ? list : [e]) this.penPoint(c);
  }

  private penPoint(e: PointerEvent): void {
    const k = this.pen;
    if (!k) return;
    const [sx, sy] = this.at(e);
    let [x, y] = this.cam.toWorld(sx, sy);
    const [l, t, r, b] = this.edge;
    x = Math.min(r - 3, Math.max(l + 3, x));
    y = Math.min(b - 3, Math.max(t + 3, y));
    k.rx = x;
    k.ry = y;
    // 指のふるえをならす
    const nx = k.x + (x - k.x) * CHALK.follow, ny = k.y + (y - k.y) * CHALK.follow;
    const d = Math.hypot(nx - k.x, ny - k.y);
    if (d < CHALK.gap / Math.max(1, this.cam.scale)) return;
    const dt = Math.max(1, e.timeStamp - k.t) / 1000;
    const speed = (d * this.cam.scale) / dt;
    const u = Math.min(1, Math.max(0, Math.log(Math.max(1, speed) / CHALK.slow) / Math.log(CHALK.fast / CHALK.slow)));
    let w = CHALK.widthRange[0] + (CHALK.widthRange[1] - CHALK.widthRange[0]) * u;
    let p = CHALK.pressRange[0] + (CHALK.pressRange[1] - CHALK.pressRange[0]) * u;
    if (e.pointerType === "pen" && e.pressure > 0) {
      w *= 0.62 + 0.6 * e.pressure;
      p = Math.min(1, 0.4 + 0.7 * e.pressure);
    }
    k.w += (w - k.w) * 0.25;
    k.p += (p - k.p) * 0.25;
    this.sfx.scratch(speed, true);
    // 点の中間どうしを、点を引っぱり役にした曲線でつなぐ
    const mx = (k.x + nx) / 2, my = (k.y + ny) / 2;
    const n = Math.max(1, Math.ceil(Math.hypot(mx - k.mx, my - k.my) / 2.6));
    if (!k.pts.length) k.pts.push(k.mx, k.my, k.w / 2, Math.min(1, k.p + 0.1));
    const from = k.pts.length - 4;
    for (let i = 1; i <= n; i++) {
      const q = i / n, o = 1 - q;
      k.pts.push(o * o * k.mx + 2 * o * q * k.x + q * q * mx, o * o * k.my + 2 * o * q * k.y + q * q * my, k.w / 2, k.p);
    }
    k.x = nx;
    k.y = ny;
    k.mx = mx;
    k.my = my;
    k.t = e.timeStamp;
    if (this.mode.k === "draw" && this.sketch) this.inkFrom(k, this.pen!.len === 0 ? 0 : from);
    if (this.tool.kind === "chalk") {
      this.crumble(mx, my, chalkRgb(CHALKS.indexOf(this.tool.color)), d * 0.05);
      this.tray.wear(this.tool.color, d);
    }
    if (k.pts.length / 4 > CHALK.maxPoints) this.penUp();
  }

  private inkFrom(k: NonNullable<BoardEngine["pen"]>, from: number): void {
    const s = this.sketch;
    if (!s) return;
    segs.clear();
    const p = k.pts;
    for (let i = from + 4; i < p.length; i += 4) {
      const l = Math.hypot(p[i] - p[i - 4], p[i + 1] - p[i - 3]);
      segs.add(p[i - 4], p[i - 3], p[i], p[i + 1], p[i - 2], p[i + 2], p[i - 1], p[i + 3], k.len, k.len + l, k.seed);
      k.len += l;
    }
    this.r.addInk(s.cur, segs);
  }

  private penUp(): void {
    const k = this.pen, s = this.sketch;
    this.pen = null;
    this.sfx.scratch(0, false);
    if (!k || !s || this.tool.kind !== "chalk") return;
    // ならしたぶんの遅れを、離した所まで引ききって埋める
    const n = k.pts.length ? Math.ceil(Math.hypot(k.rx - k.mx, k.ry - k.my) / 2.6) : 0;
    for (let i = 1; i <= n; i++) {
      const q = i / n, o = 1 - q;
      k.pts.push(o * o * k.mx + 2 * o * q * k.x + q * q * k.rx, o * o * k.my + 2 * o * q * k.y + q * q * k.ry, k.w / 2, k.p);
    }
    if (k.pts.length < 8) return;
    const ink: Ink = { pts: Float32Array.from(k.pts), color: CHALKS.indexOf(this.tool.color), seed: Math.floor(k.seed * 256) / 256 };
    s.inks.push(ink);
    segs.clear().ink(ink);
    this.r.overInk(s.base, segs, chalkRgb(ink.color));
    this.r.clearInk(s.cur);
    s.rest = 0;
    if (s.inks.reduce((n, i) => n + i.pts.length / 4, 0) > CHALK.maxPoints) this.flushSketch();
  }

  private penCancel(): void {
    this.pen = null;
    this.sfx.scratch(0, false);
    if (this.sketch) {
      this.r.clearInk(this.sketch.cur);
      if (!this.sketch.inks.length) this.dropSketch(this.sketch);
    }
  }

  private dropSketch(s: object): void {
    if (this.sketch !== s) return;
    this.r.freeInk(this.sketch.base);
    this.r.freeInk(this.sketch.cur);
    this.sketch = null;
  }

  /** 描いた線をまとめて、1 件の書きこみにする */
  flushSketch(): void {
    const s = this.sketch;
    if (!s || this.pen) return;
    if (!s.inks.length) {
      this.dropSketch(s);
      return;
    }
    const b = inkBox(s.inks, 2)!;
    const left = Math.floor(b.x), top = Math.floor(b.y);
    const a: ArticleInput = {
      id: s.id, kind: "draw", strokes: encodeInks(s.inks, left, top), left, top,
      width: Math.max(40, Math.ceil(b.w)), height: Math.max(1, Math.ceil(b.h)),
      wipes: [], createdBy: this.me.id, signature: this.me.name, hand: this.me.hand,
    };
    const gone = s;
    this.tray.save();
    this.sketch = null;
    this.adopt(a, () => {
      this.r.freeInk(gone.base);
      this.r.freeInk(gone.cur);
    });
    this.ev.drawn(a);
  }

  // ---- 黒板消し ----

  private sizeEraser(): void {
    const s = this.cam.scale;
    this.er.long = Math.min(ERASER.world[1], Math.max(ERASER.world[0], ERASER.long / s));
    this.er.short = this.er.long * (ERASER.short / ERASER.long);
  }

  private wipeTo(x: number, y: number, first: boolean): void {
    const e = this.er;
    this.sizeEraser();
    const px = first ? x : e.x, py = first ? y : e.y;
    const dx = x - px, dy = y - py, d = Math.hypot(dx, dy);
    if (!first && d < 2.5) return;
    e.x = x;
    e.y = y;
    if (d > 0) {
      // 黒板消しは、動かす向きに長い辺を立てて使う
      let goal = Math.atan2(dy, dx) - Math.PI / 2;
      let diff = (goal - e.a) % Math.PI;
      if (diff > Math.PI / 2) diff -= Math.PI;
      if (diff < -Math.PI / 2) diff += Math.PI;
      goal = e.a + diff;
      e.a += (goal - e.a) * (1 - Math.exp(-d / (ERASER.long * 0.55 / this.cam.scale)));
    }
    this.sfx.rub(d * this.cam.scale * 60, true);
    const half = (e.long / 2) * 0.96, short = e.short / 2;
    for (const [id, c] of this.chalks) {
      if (!c.ready || c.leaving) continue;
      const b = c.box;
      const x0 = c.x + b.x - half - 4, y0 = c.y + b.y - half - 4, x1 = c.x + b.x + b.w + half + 4, y1 = c.y + b.y + b.h + half + 4;
      let rec = this.rub.get(id);
      if (Math.max(px, x) < x0 || Math.min(px, x) > x1 || Math.max(py, y) < y0 || Math.min(py, y) > y1) {
        if (rec) rec.last = null;
        continue;
      }
      if (!rec) {
        let haze = this.hazeOf(id);
        // 前よりずっと大きい黒板消しなら、絵の外へはみ出すので、広げて作り直す
        if (!haze || !haze.holds(c.x + b.x - half * 2, c.y + b.y - half * 2, c.x + b.x + b.w + half * 2, c.y + b.y + b.h + half * 2)) {
          const wide = hazeOn(c, haze?.runs ?? [], half);
          if (haze) this.retire(haze);
          haze = wide;
          haze.fade = 1;
          this.hazes.set(haze.key, haze);
        }
        rec = { item: c, haze, runs: [], last: null, wet: 1 };
        this.rub.set(id, rec);
      }
      if (!rec.last) {
        rec.runs.push([px - c.x, py - c.y]);
        rec.haze.begin(this.r, half, short);
        rec.haze.to(this.r, px, py);
      }
      if (d > 0) rec.runs[rec.runs.length - 1].push(x - c.x, y - c.y);
      rec.last = [x - c.x, y - c.y];
      this.rubOn(c, rec, px, py, x, y, half, short);
    }
  }

  /** 書きこみ 1 件を、(px, py) から (x, y) までこする */
  private rubOn(c: ChalkItem, rec: { haze: Haze; wet: number }, px: number, py: number, x: number, y: number, half: number, short: number): void {
    const d = Math.hypot(x - px, y - py);
    const part: Wipe = { half, short, seed: 0.37, pts: Float32Array.from(d > 0 ? [px - c.x, py - c.y, x - c.x, y - c.y] : [x - c.x, y - c.y]) };
    c.bake(this.r);
    const gone = c.mark(part);
    // もう落ちている所を何度こすっても、新しい粉は引きずらない
    rec.wet += ((gone.length ? 1 : 0.1) - rec.wet) * (1 - Math.exp(-d / 45));
    if (c.tex) this.r.addWipe(c.tex, wipeSegs(part, 0, 0), short, rec.wet);
    rec.haze.to(this.r, x, y);
    for (const g of gone) if (this.rnd() < 0.34) this.crumble(g[0], g[1], c.tint, 1);
  }

  private finishWipe(): void {
    this.sfx.rub(0, false);
    const out: { id: string; wipes: string[]; gone: boolean }[] = [];
    const e = this.er;
    for (const [id, rec] of this.rub) {
      const c = rec.item;
      rec.haze.end(this.r);
      if (c.erased === 0 || !rec.runs.length) continue;
      const gone = c.erased >= ERASER.done;
      const add = rec.runs.filter((r) => r.length >= 2).map((r) => ({ half: (e.long / 2) * 0.96, short: e.short / 2, seed: 0.37, pts: Float32Array.from(r) }));
      const wipes = add.map((w) => encodeWipe(w, 0, 0));
      if (gone) this.leave(c, "rubbed");
      else {
        c.wipes.push(...add);
        c.art = { ...c.art, wipes: [...c.art.wipes, ...wipes] };
      }
      if (own(id)) continue;
      if (gone) this.spent.add(id);
      out.push({ id, wipes, gone });
    }
    this.rub.clear();
    if (out.length) this.ev.wiped(out);
  }

  // ---- ホイールとキー ----

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.touched();
    const [x, y] = this.at(e);
    const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? this.cam.vh : 1;
    if (e.ctrlKey || e.metaKey) {
      const k = Math.abs(e.deltaY) > 50 ? CAMERA.mouseZoom : CAMERA.wheelZoom * 2;
      this.cam.zoomSoft(x, y, Math.exp(-e.deltaY * unit * k));
    } else {
      this.cam.pan(e.deltaX * unit, e.deltaY * unit);
      this.moved = true;
    }
  };

  private onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    if (this.away || (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
    if (e.code === "Space" && !this.space && el === document.body) {
      this.space = true;
      e.preventDefault();
    }
    if (el !== this.canvas) return;
    const step = 90;
    const go: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (this.place && (go[e.key] || e.key === "Enter" || e.key === "Escape")) {
      e.preventDefault();
      const k = e.shiftKey ? 1 : 0.14;
      if (go[e.key]) this.shift(go[e.key][0] * k, go[e.key][1] * k);
      else this.ev.key(e.key === "Enter" ? "put" : "drop");
    } else if (go[e.key]) {
      e.preventDefault();
      const c = this.cam;
      c.flyTo({ x: c.x + go[e.key][0] / c.scale, y: c.y + go[e.key][1] / c.scale, scale: c.scale }, 0.16);
      this.touched();
    } else if (e.key === "Enter") {
      // いま見ているあたりの、空いた所に書く
      e.preventDefault();
      const at = this.spotFor("ここから書きます", CHALK.size) ?? { x: this.cam.x, y: this.cam.y };
      this.ev.write(at.x, at.y);
    } else if (e.key === "+" || e.key === "=" || e.key === "-") {
      this.zoomBy(e.key === "-" ? 1 / 1.25 : 1.25);
    }
  };
  private onKeyUp = (e: KeyboardEvent) => {
    if (e.code === "Space") this.space = false;
  };

  /** 板がまるごと見えているか */
  get whole(): boolean {
    return this.cam.scale < this.cam.fitScale * 1.06;
  }

  /** 板をまるごと見せる */
  showWhole(): void {
    const [l, t, r, b] = this.edge;
    this.cam.flyTo({ x: (l + r) / 2, y: (t + b) / 2, scale: this.cam.fitScale }, 0.5);
    this.touched();
  }

  /** 見ている所が、その辺の端まで来ているか */
  atEnd(side: Side): boolean {
    return this.cam.atEnd(sideIndex(side));
  }

  zoomBy(f: number): void {
    this.cam.zoomSoft(this.cam.vw / 2, this.cam.vh / 2, f);
    this.touched();
  }
}

/** 焼いたものを、板の (x, y) に置いて描くための写し */
function at(t: InkTex, x: number, y: number, k = 1): InkTex {
  return Object.create(t, {
    box: { value: { x: x + t.box.x * k, y: y + t.box.y * k, w: t.box.w * k, h: t.box.h * k } },
    dirty: { get: () => t.dirty, set: (v: boolean) => { t.dirty = v; } },
  }) as InkTex;
}

const ease = (t: number) => 1 - Math.pow(1 - t, 2.2);

/** ゆっくり変わる 0..1 */
function wave(t: number): number {
  const i = Math.floor(t), f = t - i;
  const h = (n: number) => (hash(`w${n}`) % 1000) / 1000;
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}
