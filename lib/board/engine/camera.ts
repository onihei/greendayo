import { BOARD, CAMERA } from "../tuning";

export type Bounds = { left: number; top: number; right: number; bottom: number };
export type View = { x: number; y: number; scale: number };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** 板のどこを、どれだけ寄って見ているか。(x, y) は画面のまん中に来る板の位置 */
export class Camera {
  x = 0;
  y = 0;
  scale = 1;
  vw = 1;
  vh = 1;
  bounds: Bounds = { left: 0, top: 0, right: 1, bottom: 1 };
  /** 画面のうち、上の帯や粉受けに隠れるところ (画面の px)。板はその内側で動かす */
  inset = { left: 0, top: 0, right: 0, bottom: 0 };

  private vx = 0;
  private vy = 0;
  private held = false;
  private fly: { from: View; to: View; t: number; time: number; done?: () => void } | null = null;
  private zoom: { sx: number; sy: number; target: number } | null = null;

  /** 板がまるごと入る倍率 */
  get fitScale(): number {
    const { left, top, right, bottom } = this.bounds;
    const w = this.vw - this.inset.left - this.inset.right;
    const h = this.vh - this.inset.top - this.inset.bottom;
    return Math.min(w / (right - left + BOARD.wall.x), h / (bottom - top + BOARD.wall.y + BOARD.frame + BOARD.sill));
  }

  get minScale(): number {
    return Math.min(1, Math.max(CAMERA.minScale, this.fitScale));
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [this.x + (sx - this.vw / 2) / this.scale, this.y + (sy - this.vh / 2) / this.scale];
  }

  toScreen(x: number, y: number, z = 0): [number, number] {
    const k = this.scale / (1 - (z * this.scale) / CAMERA.eye);
    return [(x - this.x) * k + this.vw / 2, (y - this.y) * k + this.vh / 2];
  }

  /** 画面のまん中を置いてよい範囲。板より画面が広いときは、横はまん中、縦は粉受けに載せる */
  private range(scale: number) {
    const { left, top, right, bottom } = this.bounds;
    const i = this.inset;
    let x0 = left - BOARD.wall.x + (this.vw / 2 - i.left) / scale;
    let x1 = right + BOARD.wall.x - (this.vw / 2 - i.right) / scale;
    if (x0 > x1) x0 = x1 = (left + right) / 2 + (i.right - i.left) / 2 / scale;
    let y0 = top - BOARD.wall.y + (this.vh / 2 - i.top) / scale;
    const y1 = bottom + BOARD.frame + BOARD.sill - (this.vh / 2 - i.bottom) / scale;
    if (y0 > y1) y0 = y1;
    return { x0, x1, y0, y1 };
  }

  /** 板の左・上・右・下の、これ以上は動かせない所まで来ているか。まるごと見えている向きは false */
  atEnd(i: number): boolean {
    const r = this.range(this.scale), near = 14 / this.scale, much = 60 / this.scale;
    if (i % 2 === 0) return r.x1 - r.x0 > much && (i ? this.x > r.x1 - near : this.x < r.x0 + near);
    return r.y1 - r.y0 > much && (i === 3 ? this.y > r.y1 - near : this.y < r.y0 + near);
  }

  clampView(v: View): View {
    const scale = clamp(v.scale, this.minScale, CAMERA.maxScale);
    const r = this.range(scale);
    return { x: clamp(v.x, r.x0, r.x1), y: clamp(v.y, r.y0, r.y1), scale };
  }

  jump(v: View) {
    const c = this.clampView(v);
    this.x = c.x;
    this.y = c.y;
    this.scale = c.scale;
    this.stop();
  }

  stop() {
    this.vx = this.vy = 0;
    this.fly = null;
    this.zoom = null;
  }

  flyTo(v: View, time: number, done?: () => void, free = false) {
    this.stop();
    this.fly = { from: { x: this.x, y: this.y, scale: this.scale }, to: free ? v : this.clampView(v), t: 0, time, done };
  }

  hold() {
    this.stop();
    this.held = true;
  }

  /** 指の動き (画面の px) だけ板を動かす。端の外では重くなる */
  drag(dx: number, dy: number) {
    const r = this.range(this.scale);
    const pull = (pos: number, lo: number, hi: number, d: number, dim: number) => {
      const over = pos < lo ? lo - pos : pos > hi ? pos - hi : 0;
      const outward = (pos <= lo && d < 0) || (pos >= hi && d > 0);
      if (!outward) return pos + d;
      // iOS の式 f(x) = (1 - 1/(x·c/d + 1))·d の傾き
      const u = (over * this.scale) / dim;
      const k = CAMERA.rubber * Math.pow(Math.max(0, 1 - u), 2);
      return pos + d * k;
    };
    this.x = pull(this.x, r.x0, r.x1, -dx / this.scale, this.vw);
    this.y = pull(this.y, r.y0, r.y1, -dy / this.scale, this.vh);
  }

  /** 画面の点 (sx, sy) を動かさずに倍率を変える */
  zoomAt(sx: number, sy: number, scale: number) {
    const lo = this.minScale;
    // 端の倍率を越えたぶんは 1/3 だけ付いてくる
    const s = scale < lo ? lo * Math.pow(scale / lo, 0.33) : scale > CAMERA.maxScale ? CAMERA.maxScale * Math.pow(scale / CAMERA.maxScale, 0.33) : scale;
    const [wx, wy] = this.toWorld(sx, sy);
    this.scale = s;
    this.x = wx - (sx - this.vw / 2) / s;
    this.y = wy - (sy - this.vh / 2) / s;
  }

  zoomSoft(sx: number, sy: number, factor: number) {
    const base = this.zoom ? this.zoom.target : this.scale;
    this.fly = null;
    this.zoom = { sx, sy, target: clamp(base * factor, this.minScale, CAMERA.maxScale) };
  }

  pan(dx: number, dy: number) {
    this.fly = null;
    this.drag(-dx, -dy);
  }

  release(vx: number, vy: number) {
    this.held = false;
    this.vx = -vx / this.scale;
    this.vy = -vy / this.scale;
  }

  /** 動いているあいだ true */
  update(dt: number): boolean {
    if (this.fly) {
      const f = this.fly;
      f.t = Math.min(f.time, f.t + dt);
      const u = f.time > 0 ? f.t / f.time : 1;
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      this.scale = Math.exp(Math.log(f.from.scale) * (1 - e) + Math.log(f.to.scale) * e);
      // 倍率と位置がずれて見えないよう、行き先が画面の上をまっすぐ動くようにする
      const a = f.from.scale === f.to.scale ? e : (1 / f.from.scale - 1 / this.scale) / (1 / f.from.scale - 1 / f.to.scale);
      this.x = f.from.x + (f.to.x - f.from.x) * a;
      this.y = f.from.y + (f.to.y - f.from.y) * a;
      if (u >= 1) {
        this.fly = null;
        f.done?.();
      }
      return true;
    }
    if (this.held) return false;
    let moving = false;
    if (this.zoom) {
      const z = this.zoom;
      const k = 1 - Math.exp(-dt / CAMERA.zoomFollow);
      const s = Math.exp(Math.log(this.scale) + (Math.log(z.target) - Math.log(this.scale)) * k);
      this.zoomAt(z.sx, z.sy, s);
      if (Math.abs(Math.log(z.target / this.scale)) < 0.0015) this.zoom = null;
      moving = true;
    }
    const lo = this.minScale;
    if (!this.zoom && (this.scale < lo - 1e-4 || this.scale > CAMERA.maxScale + 1e-4)) {
      const t = clamp(this.scale, lo, CAMERA.maxScale);
      const k = 1 - Math.exp((-dt * 2 * Math.PI) / CAMERA.settle);
      this.zoomAtFree(this.vw / 2, this.vh / 2, this.scale + (t - this.scale) * k);
      if (Math.abs(this.scale - t) < 1e-4) this.scale = t;
      moving = true;
    }
    const r = this.range(this.scale);
    const w = (2 * Math.PI) / CAMERA.settle;
    const axis = (pos: number, v: number, a: number, b: number): [number, number] => {
      const goal = clamp(pos, a, b);
      const off = pos - goal;
      if (off !== 0) {
        // 端の外。減衰比 1 のばねで戻る
        const c = v + w * off;
        const e = Math.exp(-w * dt);
        const o = (off + c * dt) * e;
        const nv = (v - w * c * dt) * e;
        if (Math.abs(o) * this.scale < 0.15 && Math.abs(nv) * this.scale < 4) return [goal, 0];
        return [goal + o, nv];
      }
      if (v === 0) return [pos, 0];
      const e = Math.exp(-dt / CAMERA.glide);
      const nv = v * e;
      return [pos + (v - nv) * CAMERA.glide, Math.abs(nv) * this.scale < 6 ? 0 : nv];
    };
    const [nx, nvx] = axis(this.x, this.vx, r.x0, r.x1);
    const [ny, nvy] = axis(this.y, this.vy, r.y0, r.y1);
    if (nx !== this.x || ny !== this.y) moving = true;
    this.x = nx;
    this.y = ny;
    this.vx = nvx;
    this.vy = nvy;
    return moving;
  }

  private zoomAtFree(sx: number, sy: number, s: number) {
    const [wx, wy] = this.toWorld(sx, sy);
    this.scale = s;
    this.x = wx - (sx - this.vw / 2) / s;
    this.y = wy - (sy - this.vh / 2) / s;
  }
}
