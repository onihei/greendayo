import { BOARD, CAMERA, LIGHT, PULL } from "../tuning";
import { rng } from "../random";
import type { Stamp } from "../layout";
import { Batch, Program, Soup, dispose, into, mips, target, type GL, type Target } from "./gl";
import * as S from "./shaders";
import { PULL_FS } from "./shaders-things";
import { CANOPY, canopy, sheenAt, tiled, type Sky } from "./light";
import type { Bounds, Camera } from "./camera";
import type { Box, Segs } from "./ink";

export type RGB = readonly [number, number, number];
export type Rect = readonly [number, number, number, number];

/** 焼いた書きこみ。1 色なら 1 チャンネル、色が混じれば 4 チャンネル */
export type InkTex = { box: Box; res: number; mono: boolean; mask: Target; wipe: Target | null; dirty: boolean };

export type Panel = { rect: Rect; seed: number; fresh: number };

/** 木もれ日の絵の 1 画素が受けもつ広さ (板の px) */
const LEAF_PX = 3;
const INK = [4, 4, 3];
const LEAFY = [4, 4];

export class Renderer {
  readonly gl: GL;
  private p: Record<"grain" | "ink" | "wipe" | "paint" | "stamp" | "copy" | "haze" | "panel" | "room" | "chalk" | "smear" | "sweep" | "settle" | "pull" | "leaf" | "blur" | "light" | "dust", Program>;
  readonly quad: Batch;
  private segs: Batch;
  private soup: Soup;
  private leaves: Batch;
  private suns: Batch;
  private leafCount = 0;
  private sunCount = 0;
  private leafMonth = -1;
  private dustB: Batch;
  readonly grain: Target;
  private haze: Target;
  private leafMask: Target;
  /** 揺れの絵。from から to へ少しずつ移るあいだに、その次の next を描いておく */
  private poses: Target[];
  private from: Target;
  private to: Target;
  private next: Target;
  private mixed = 0;
  /** next のために、もう描いた葉の数と、その揺れ (時刻と風) */
  private grown = 0;
  private pose: [number, number] = [0, 0];
  light: Target;
  /** いまの光。relight で決まり、どの絵もこれを受ける */
  sky!: Sky;
  private none: Target;
  private tmp: Target | null = null;
  private stamps = new Map<string, WebGLTexture>();
  private stampCanvas: HTMLCanvasElement | null = null;
  vw = 1;
  vh = 1;
  dpr = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    // 画素の細かい画面では、ふちのギザギザは見えないので省く
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: window.devicePixelRatio < 2, depth: false, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
    if (!gl) throw new Error("webgl2");
    this.gl = gl;
    const mk = (vs: string, fs: string, n: string) => new Program(gl, vs, fs, n);
    this.p = {
      grain: mk(S.FULL_VS, S.GRAIN_FS, "grain"),
      ink: mk(S.INK_VS, S.INK_FS, "ink"),
      wipe: mk(S.INK_VS, S.WIPE_FS, "wipe"),
      stamp: mk(S.STAMP_VS, S.STAMP_FS, "stamp"),
      copy: mk(S.FULL_VS, S.COPY_FS, "copy"),
      haze: mk(S.INK_VS, S.HAZE_FS, "haze"),
      panel: mk(S.QUAD_VS, S.PANEL_FS, "panel"),
      room: mk(S.QUAD_VS, S.ROOM_FS, "room"),
      chalk: mk(S.QUAD_VS, S.CHALK_FS, "chalk"),
      smear: mk(S.QUAD_VS, S.SMEAR_FS, "smear"),
      sweep: mk(S.SWEEP_VS, S.SWEEP_FS, "sweep"),
      settle: mk(S.SETTLE_VS, S.SETTLE_FS, "settle"),
      paint: mk(S.QUAD_VS, S.PAINT_FS, "paint"),
      pull: mk(S.QUAD_VS, PULL_FS, "pull"),
      leaf: mk(S.LEAF_VS, S.LEAF_FS, "leaf"),
      blur: mk(S.FULL_VS, S.SUNBLUR_FS, "blur"),
      light: mk(S.FULL_VS, S.LIGHT_FS, "light"),
      dust: mk(S.DUST_VS, S.DUST_FS, "dust"),
    };
    this.quad = new Batch(gl);
    this.segs = new Batch(gl, INK);
    this.soup = new Soup(gl, [2, 2, 1]);
    this.leaves = new Batch(gl, LEAFY);
    this.suns = new Batch(gl, LEAFY);
    this.dustB = new Batch(gl, [4, 3]);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    this.grain = target(gl, 512, 512, "rgba8", { mips: true, repeat: true });
    into(gl, this.grain);
    this.blend("off");
    this.p.grain.use();
    this.quad.draw();
    mips(gl, this.grain);

    this.none = target(gl, 1, 1, "rgba8");
    this.haze = target(gl, 1024, 1024, "rgba8", { mips: true, repeat: true });
    this.bakeHaze();
    this.leafMask = target(gl, CANOPY.w / 2.5, CANOPY.h / 2.5, "rg8", { repeat: true });
    this.poses = [0, 1, 2].map(() => target(gl, CANOPY.w / LEAF_PX, Math.round(CANOPY.h / LEAF_PX), "rg8", { repeat: true, mips: true }));
    [this.from, this.to, this.next] = this.poses;
    this.light = target(gl, 4, 4, "rgba8");
  }

  blend(mode: "off" | "over" | "max" | "mul" | "add" | "wipe"): void {
    const gl = this.gl;
    if (mode === "off") {
      gl.disable(gl.BLEND);
      return;
    }
    gl.enable(gl.BLEND);
    if (mode === "wipe") {
      // 拭いた割合は大きいほうを残し、引きずった粉は新しいほうに置きかえる
      gl.blendEquationSeparate(gl.FUNC_ADD, gl.MAX);
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE);
      return;
    }
    gl.blendEquation(mode === "max" ? gl.MAX : gl.FUNC_ADD);
    if (mode === "over") gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    else if (mode === "mul") gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
    else gl.blendFunc(gl.ONE, gl.ONE);
  }

  resize(vw: number, vh: number, dpr: number): void {
    const gl = this.gl;
    this.vw = vw;
    this.vh = vh;
    this.dpr = dpr;
    const w = Math.max(1, Math.round(vw * dpr)), h = Math.max(1, Math.round(vh * dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  /** 光の絵の 1 画素が受けもつ広さ (画面の px)。引いて見るほど、板の影は画面の上で細かくなるので、絵も細かくする */
  private lightStep(scale: number): number {
    const step = scale < 0.4 ? 1 : scale < 0.7 ? 2 : 3;
    const w = Math.max(4, Math.ceil(this.vw / step)), h = Math.max(4, Math.ceil(this.vh / step));
    if (this.light.w !== w || this.light.h !== h) {
      dispose(this.gl, this.light);
      this.light = target(this.gl, w, h, "rgba8");
    }
    return step;
  }

  private still: WebGLTexture | null = null;

  /** 描いたばかりの画面を写しとる。描いたのと同じコマのうちに呼ぶ */
  snap(): void {
    const gl = this.gl;
    this.begin();
    if (!this.still) {
      this.still = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.still);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.still);
    gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, 0, 0, this.canvas.width, this.canvas.height, 0);
  }

  /** 写しとった画面を、k の濃さで重ねる */
  overlay(k: number): void {
    if (!this.still) return;
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendColor(0, 0, 0, k);
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    this.p.copy.use().tex("uSrc", 0, this.still).f("uTint", 0, 0, 0, 0);
    this.quad.draw();
  }

  unsnap(): void {
    this.gl.deleteTexture(this.still);
    this.still = null;
  }

  // ---- はじめに 1 度だけ焼くもの ----

  /** 何百回も拭いた板のもや。端がつながるように、はみ出した分は反対側にも引く */
  private bakeHaze(): void {
    const gl = this.gl;
    const N = 1900;
    const r = rng(41);
    const d: number[] = [];
    for (let i = 0; i < 210; i++) {
      const flat = r() < 0.8;
      const a = flat ? (r() - 0.5) * 0.34 : (r() - 0.5) * 2.4;
      const len = 260 + r() * 900;
      const x = r() * N, y = r() * N;
      const dx = Math.cos(a) * len, dy = Math.sin(a) * len;
      const w = 40 + r() * 16;
      const val = r() < 0.42 ? 0.05 + r() * 0.12 : 0.25 + r() * 0.75;
      const al = 0.3 + r() * 0.45;
      const seed = r(), u = r() * 9000;
      for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
        const x0 = x + ox, y0 = y + oy, x1 = x0 + dx, y1 = y0 + dy;
        if (Math.max(x0, x1) < -80 || Math.min(x0, x1) > N + 80 || Math.max(y0, y1) < -80 || Math.min(y0, y1) > N + 80) continue;
        d.push(x0, y0, x1, y1, w, w, val, al, u, u + len, seed);
      }
    }
    into(gl, this.haze);
    gl.clearColor(0.3, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.blend("over");
    this.p.haze.use().f("uBox", 0, 0, N, N).f("uGrow", 20).tex("uGrain", 0, this.grain.tex);
    this.segs.data(new Float32Array(d));
    this.segs.draw(d.length / 11);
    mips(gl, this.haze);
  }

  // ---- 書きこみを焼く ----

  createInk(box: Box, res: number, mono: boolean): InkTex {
    const max = 2048;
    const k = Math.min(res, max / Math.max(box.w, box.h));
    const w = Math.max(2, Math.ceil(box.w * k)), h = Math.max(2, Math.ceil(box.h * k));
    // 端数を切り上げたぶん、箱も合わせる
    const b = { x: box.x, y: box.y, w: w / k, h: h / k };
    return { box: b, res: k, mono, mask: target(this.gl, w, h, mono ? "r8" : "rgba8", { mips: true }), wipe: null, dirty: true };
  }

  freeInk(t: InkTex | null): void {
    if (!t) return;
    dispose(this.gl, t.mask);
    dispose(this.gl, t.wipe);
  }

  inkBytes(t: InkTex): number {
    return t.mask.bytes + (t.wipe?.bytes ?? 0);
  }

  clearInk(t: InkTex): void {
    const gl = this.gl;
    into(gl, t.mask);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    t.dirty = true;
  }

  private drawSegs(p: Program, t: InkTex, s: Segs, grow: number): void {
    const b = t.box;
    p.f("uBox", b.x, b.y, b.w, b.h).f("uGrow", grow).tex("uGrain", 0, this.grain.tex);
    this.segs.data(s.view());
    this.segs.draw(s.n);
  }

  /** 1 色の書きこみに線を足す */
  addInk(t: InkTex, s: Segs, tint: RGB | null = null): void {
    if (!s.n) return;
    into(this.gl, t.mask);
    this.blend("max");
    const p = this.p.ink.use().f("uMono", tint ? 0 : 1).f("uAa", 0.75 / t.res);
    if (tint) p.f("uTint", tint[0], tint[1], tint[2]);
    this.drawSegs(p, t, s, 1.5 / t.res);
    t.dirty = true;
  }

  /** 色の混じる書きこみに、1 本を上から重ねる */
  overInk(t: InkTex, s: Segs, tint: RGB): void {
    if (!s.n) return;
    const gl = this.gl;
    const m = t.mask;
    if (!this.tmp || this.tmp.w < m.w || this.tmp.h < m.h) {
      dispose(gl, this.tmp);
      this.tmp = target(gl, Math.max(m.w, this.tmp?.w ?? 0), Math.max(m.h, this.tmp?.h ?? 0), "r8", { nearest: true });
    }
    const tmp = this.tmp;
    gl.bindFramebuffer(gl.FRAMEBUFFER, tmp.fbo);
    gl.viewport(0, 0, m.w, m.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.blend("max");
    this.drawSegs(this.p.ink.use().f("uMono", 1).f("uAa", 0.75 / t.res), t, s, 1.5 / t.res);
    gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo);
    // tmp は大きめに取ってあるので、左下をそろえて写す
    gl.viewport(0, 0, tmp.w, tmp.h);
    this.blend("over");
    this.p.copy.use().tex("uSrc", 0, tmp.tex).f("uTint", tint[0], tint[1], tint[2], 1);
    this.quad.draw();
    t.dirty = true;
  }

  /** 書き順の無い字 (絵文字など) を、線画で足す。nib は線の太さ (板の px) */
  addStamp(t: InkTex, s: Stamp, nib: number): void {
    const gl = this.gl;
    const tex = this.stampTex(s.ch);
    if (!tex) return;
    into(gl, t.mask);
    this.blend("max");
    const b = t.box;
    this.p.stamp.use().tex("uSrc", 0, tex).f("uBox", b.x, b.y, b.w, b.h).f("uAt", s.x, s.y, s.size * 0.62, s.angle).f("uNib", (nib * 0.36) / (s.size * 1.24));
    this.quad.draw();
    t.dirty = true;
  }

  private stampTex(ch: string): WebGLTexture | null {
    const hit = this.stamps.get(ch);
    if (hit) return hit;
    const gl = this.gl;
    const N = 128;
    const c = (this.stampCanvas ??= document.createElement("canvas"));
    c.width = c.height = N;
    const g = c.getContext("2d", { willReadFrequently: false });
    if (!g) return null;
    g.clearRect(0, 0, N, N);
    g.fillStyle = "#fff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `96px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    g.fillText(ch, N / 2, N / 2 + 6, N);
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    this.stamps.set(ch, t);
    return t;
  }

  /** 黒板消しの通ったあとを足す。drag は、引きずる粉の量 */
  addWipe(t: InkTex, s: Segs, short: number, drag = 1): void {
    if (!s.n) return;
    const gl = this.gl;
    this.fresh(t);
    t.wipe ??= target(gl, Math.max(2, t.mask.w >> 1), Math.max(2, t.mask.h >> 1), "rgba8");
    into(gl, t.wipe);
    this.blend("wipe");
    this.drawSegs(this.p.wipe.use().f("uShort", short).f("uMono", t.mono ? 1 : 0).f("uDrag", drag).tex("uMask", 1, t.mask.tex), t, s, short + 2);
  }

  /** くもりの絵に、黒板消しが通った帯を足す。あとから通ったほうが、前のすじを塗りかえる */
  sweep(t: InkTex, v: Float32Array, tint: RGB, seed: number): void {
    const b = t.box;
    into(this.gl, t.mask);
    this.blend("over");
    this.p.sweep.use().f("uBox", b.x, b.y, b.w, b.h).f("uTint", tint[0], tint[1], tint[2]).f("uSeed", seed).tex("uGrain", 0, this.grain.tex);
    this.soup.draw(v);
    t.dirty = true;
  }

  /** 書きこみのそばに引きずられた粉を、くもりの絵へ移す。(x, y) は書きこみの左上 */
  settle(t: InkTex, from: InkTex, x: number, y: number, tint: RGB): void {
    if (!from.wipe) return;
    const b = t.box, c = from.box;
    into(this.gl, t.mask);
    this.blend("max");
    this.p.settle.use().f("uBox", b.x, b.y, b.w, b.h).f("uRect", x + c.x, y + c.y, x + c.x + c.w, y + c.y + c.h)
      .f("uTint", tint[0], tint[1], tint[2], from.mono ? 1 : 0).tex("uGrain", 0, this.grain.tex).tex("uWipe", 1, from.wipe.tex);
    this.quad.draw();
    t.dirty = true;
  }

  clearWipe(t: InkTex): void {
    if (!t.wipe) return;
    dispose(this.gl, t.wipe);
    t.wipe = null;
  }

  // ---- 光 ----

  /**
   * 木もれ日を dt 秒ぶん進める。葉は 3 万枚あって、この絵でいちばん重い。揺れの絵は LIGHT.pose 秒に 1 枚だけにして、
   * あいだは前後の 2 枚をまぜる。次の 1 枚は、何コマにも分けて少しずつ描く。dt が Infinity なら、いちどに描いてすぐ見せる
   */
  sway(dt: number, t: number, gust: number, now: Date, sky: Sky): void {
    const gl = this.gl, month = now.getMonth(), whole = dt === Infinity || this.leafMonth !== month;
    if (this.leafMonth !== month) {
      const d = canopy(now);
      const leaves = tiled(d.leaves), suns = tiled(d.suns);
      this.leaves.data(leaves, false);
      this.suns.data(suns, false);
      this.leafCount = leaves.length / 8;
      this.sunCount = suns.length / 8;
      this.leafMonth = month;
    }
    if (whole) this.grown = 0;
    this.mixed = whole ? 1 : this.mixed + dt / LIGHT.pose;
    // 板に斜めに当たる光なので、太陽の丸い像は日ざしの向きにのびる
    const l = Math.hypot(sky.cast[0], sky.cast[1]) || 1, cx = sky.cast[0] / l, cy = sky.cast[1] / l;
    const long = Math.min(1.9, Math.hypot(1, l));
    into(gl, this.leafMask);
    if (!this.grown) {
      this.pose = [t, gust];
      gl.clearColor(1, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    this.p.leaf.use().f("uSize", CANOPY.w, CANOPY.h).f("uT", this.pose[0]).f("uGust", this.pose[1]).f("uLean", cx, cy, long);
    // 終わりの 2 割の時間は、ぼかすコマのために空けておく
    const upto = Math.min(this.leafCount, Math.ceil(this.leafCount * this.mixed * 1.25));
    if (upto > this.grown) {
      this.blend("over");
      this.leaves.draw(upto - this.grown, this.grown);
      this.grown = upto;
    }
    if (this.mixed < 1) return;
    this.blend("add");
    this.suns.draw(this.sunCount);
    into(gl, this.next);
    this.blend("off");
    // 枝は窓の外 3m と 9m
    const near = (3000 * LIGHT.sun) / 2 / 1.5;
    this.p.blur.use().tex("uSrc", 0, this.leafMask.tex)
      .f("uA", (cx * near * long) / CANOPY.w, (cy * near * long) / CANOPY.h)
      .f("uB", (-cy * near) / CANOPY.w, (cx * near) / CANOPY.h).f("uFar", 3);
    this.quad.draw();
    mips(gl, this.next);
    this.from = whole ? this.next : this.to;
    this.to = this.next;
    this.next = this.poses.find((p) => p !== this.from && p !== this.to)!;
    this.mixed = whole ? 0 : Math.min(0.999, this.mixed - 1);
    this.grown = 0;
  }

  relight(cam: Camera, sky: Sky, board: Bounds, cloud: number): void {
    this.sky = sky;
    const step = this.lightStep(cam.scale);
    into(this.gl, this.light);
    this.blend("off");
    this.p.light.use()
      .f("uCam", cam.x, cam.y, cam.scale, CAMERA.eye).f("uView", this.vw, this.vh)
      .f("uSun", sky.sun[0] * cloud, sky.sun[1] * cloud, sky.sun[2] * cloud)
      .f("uAmb", ...sky.amb).f("uLamp", ...sky.lamp)
      .f("uBoard", board.left, board.top, board.right, board.bottom)
      .f("uWin", ...sky.win).f("uSoft", sky.soft)
      .f("uLod", Math.max(0, Math.log2(step / cam.scale / LEAF_PX)))
      .f("uMix", this.mixed).tex("uLeaf", 0, this.from.tex).tex("uNext", 1, this.to.tex);
    this.quad.draw();
  }

  // ---- 画面 ----

  begin(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  /** どのシェーダにも要る、目の位置と光 */
  lit(p: Program, cam: Camera): Program {
    const { sky } = this;
    return p.use()
      .f("uAmb", ...sky.amb).f("uCast", ...sky.cast).f("uKey", ...sky.key).f("uDay", sky.day)
      .f("uCam", cam.x, cam.y, cam.scale, CAMERA.eye).f("uView", this.vw, this.vh)
      .f("uRes", this.canvas.width, this.canvas.height)
      .f("uPix", 1 / (cam.scale * this.dpr))
      .tex("uLight", 0, this.light.tex).tex("uGrain", 1, this.grain.tex);
  }

  room(cam: Camera, b: Bounds): void {
    const [x0, y0] = cam.toWorld(0, 0), [x1, y1] = cam.toWorld(this.vw, this.vh);
    if (x0 >= b.left && y0 >= b.top && x1 <= b.right && y1 <= b.bottom) return;
    this.blend("off");
    this.lit(this.p.room, cam)
      .f("uRect", x0, y0, x1, y1).f("uBoard", b.left, b.top, b.right, b.bottom)
      .f("uFrame", BOARD.frame);
    this.quad.draw();
  }

  panels(cam: Camera, b: Bounds, list: Panel[]): void {
    this.blend("off");
    const [sx, sy] = sheenAt(b, cam.x, cam.y, this.sky);
    const p = this.lit(this.p.panel, cam)
      .f("uBoard", b.left, b.top, b.right, b.bottom)
      .f("uSheen", sx, sy, 720, this.sky.sheen).tex("uHaze", 2, this.haze.tex);
    for (const k of list) {
      if (!this.sees(cam, k.rect)) continue;
      p.f("uRect", ...k.rect).f("uTone", k.seed, k.fresh, 0, 0);
      this.quad.draw();
    }
  }

  /** 枠の引き手。(x, y) はまん中、hot は触れている度合い */
  pull(cam: Camera, b: Bounds, x: number, y: number, upright: boolean, hot: number): void {
    // 引いて見ても、指で狙える大きさより小さくしない
    const k = Math.max(1, PULL.least / (PULL.long * cam.scale)), hx = (PULL.long * k) / 2, hy = (PULL.thick * k) / 2;
    const [w, h] = upright ? [hy, hx] : [hx, hy], pad = 30 * k + 52;
    this.blend("over");
    this.lit(this.p.pull, cam).f("uRect", x - w - pad, y - h - pad, x + w + pad, y + h + pad)
      .f("uPull", x, y, hx, hy).f("uLook", upright ? 1 : 0, hot).f("uBoard", b.left, b.top, b.right, b.bottom);
    this.quad.draw();
  }

  sees(cam: Camera, r: Rect, pad = 0): boolean {
    const hw = this.vw / 2 / cam.scale + pad, hh = this.vh / 2 / cam.scale + pad;
    return r[2] > cam.x - hw && r[0] < cam.x + hw && r[3] > cam.y - hh && r[1] < cam.y + hh;
  }

  smear(cam: Camera, t: InkTex, fade: number): void {
    this.fresh(t);
    const b = t.box;
    this.blend("over");
    this.lit(this.p.smear, cam).f("uRect", b.x, b.y, b.x + b.w, b.y + b.h).f("uFade", fade).tex("uMask", 2, t.mask.tex);
    this.quad.draw();
  }

  /** 焼いたばかりなら、縮めた絵も作り直す */
  private fresh(t: InkTex): void {
    if (!t.dirty) return;
    mips(this.gl, t.mask);
    t.dirty = false;
  }

  chalk(cam: Camera, t: InkTex, tint: RGB, fade = 1, ghost = 0, drag = 1): void {
    this.fresh(t);
    const b = t.box;
    this.blend("over");
    this.lit(this.p.chalk, cam)
      .f("uRect", b.x, b.y, b.x + b.w, b.y + b.h)
      .f("uTint", tint[0], tint[1], tint[2], t.mono ? 1 : 0)
      .f("uFade", fade).f("uGhost", ghost).f("uDrag", drag)
      // 粉の広がりは板の上で約 4px
      .f("uLod", Math.log2(4 * t.res))
      .tex("uMask", 2, t.mask.tex).tex("uWipe", 3, (t.wipe ?? this.none).tex);
    this.quad.draw();
  }

  /** 端末の字で刷るもの。draw は板の px で描く */
  printed(w: number, h: number, res: number, draw: (g: CanvasRenderingContext2D) => void, old?: Target | null): Target | null {
    const c = document.createElement("canvas");
    c.width = Math.round(w * res);
    c.height = Math.round(h * res);
    const g = c.getContext("2d");
    if (!g) return null;
    g.scale(res, res);
    g.fillStyle = g.strokeStyle = "#fff";
    draw(g);
    const gl = this.gl;
    dispose(gl, old);
    const t = target(gl, c.width, c.height, "rgba8", { mips: true });
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    mips(gl, t);
    return t;
  }

  paint(cam: Camera, t: Target, x: number, y: number, w: number, h: number): void {
    this.blend("over");
    this.lit(this.p.paint, cam).f("uRect", x, y, x + w, y + h).tex("uMask", 2, t.tex);
    this.quad.draw();
  }

  dust(cam: Camera, d: Float32Array, n: number): void {
    if (!n) return;
    this.blend("over");
    this.lit(this.p.dust, cam);
    this.dustB.data(d.subarray(0, n * 7));
    this.dustB.draw(n);
  }
}
