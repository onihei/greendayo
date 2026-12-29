import type { PhotoArticle } from "@/types/article";
import { hash, rng } from "../random";
import { PEEL } from "../tuning";
import { handOf } from "../hand";
import { loadGlyphs } from "../glyphs";
import { layoutText } from "../layout";
import { Segs, inkBox } from "./ink";
import { MAGNET_RGB, PRINT, PrintMesh, printHeight, type Magnet, type PhotoPainter } from "./photos";
import { fit, levelFor, picture } from "./pictures";
import type { InkTex, Renderer } from "./renderer";
import { Sheet } from "./sheet";

const segs = new Segs();

export type PhotoState = "enter" | "rest" | "held" | "fall" | "gone";

export class PhotoItem {
  sheet: Sheet;
  mesh: PrintMesh | null = null;
  state: PhotoState = "rest";
  img: WebGLTexture | null = null;
  fit: [number, number, number, number] = [1, 1, 0, 0];
  dev = 0;
  sig: InkTex | null = null;
  /** 上の両かどのマグネット */
  magnets: Magnet[];
  /** 貼られるときの、板からの浮き */
  lift = 0;
  private lv = 0;
  private t = 0;
  /** まだサーバに無い絵。貼る前と、送っているあいだだけ持つ */
  canvas: HTMLCanvasElement | null = null;
  /** 持っている絵の大きさ (長い辺の px) と、GPU のメモリ */
  level = 0;
  bytes = 0;
  /** 最後に描いたコマ */
  used = 0;
  private asked = 0;
  private broken = false;
  private signed = false;
  /** free したあとに届いた絵を捨てるための番号 */
  private gen = 0;
  readonly h: number;
  /** マグネットが板に戻ったときに 1 度だけ立つ */
  clicked = false;
  /** 形が動いていて、もう一度だけ作り直しが要る */
  stale = false;

  constructor(public art: PhotoArticle, enter: boolean) {
    this.h = printHeight(art.width, art.ratio);
    this.sheet = this.fresh();
    this.magnets = this.magnetsAt();
    if (enter) {
      this.state = "enter";
      this.lift = 170;
      for (const m of this.magnets) {
        m.z = 260;
        m.fade = 0;
      }
    }
  }

  private fresh(): Sheet {
    const a = this.art;
    const r = rng(hash(a.id));
    const c = 0.45 + r() * 0.75;
    // 貼る人の手なので、左右の高さと、かどからの近さは少しずつちがう
    const hold = (left: boolean) => {
      const u = (PRINT.magnet * (0.95 + r() * 0.75)) / a.width;
      return { u: left ? u : 1 - u, v: (PRINT.magnet * (0.72 + r() * 0.5)) / this.h, r: 9 };
    };
    return new Sheet(a.left + a.width / 2, a.top + this.h / 2, a.width, this.h, a.angle, c, [hold(true), hold(false)]);
  }

  private magnetsAt(): Magnet[] {
    const s = this.sheet;
    const c = Math.cos(s.angle), n = Math.sin(s.angle);
    // もう 1 つは、手もとにあった別の色のことが多い
    const names = Object.keys(MAGNET_RGB), first = Math.max(0, names.indexOf(this.art.magnet)), k = hash(this.art.id) % 7;
    return s.grips.map((g, i) => {
      const lx = (g.u - 0.5) * s.w, ly = (g.v - 0.5) * s.h;
      const col = MAGNET_RGB[names[(first + (i && k > 2 ? k - 2 : 0)) % names.length]];
      return { x: s.x + lx * c - ly * n, y: s.y + lx * n + ly * c, z: 0, tilt: [0, 0], col, fade: 1 };
    });
  }

  get imgH(): number {
    return (this.art.width - PRINT.border * 2) * this.art.ratio;
  }

  /** 傾きを戻した、紙の上の座標 (左上が 0,0) */
  local(x: number, y: number): [number, number] {
    const s = this.sheet, c = Math.cos(s.angle), n = Math.sin(s.angle);
    const dx = x - s.x, dy = y - s.y;
    return [dx * c + dy * n + s.w / 2, -dx * n + dy * c + s.h / 2];
  }

  inside(x: number, y: number, pad = 0): boolean {
    const [u, v] = this.local(x, y);
    return u > -pad && v > -pad && u < this.sheet.w + pad && v < this.sheet.h + pad;
  }

  /** つまめる角までの距離 */
  corner(x: number, y: number): number {
    const [u, v] = this.local(x, y);
    const { w, h } = this.sheet;
    return Math.min(Math.hypot(u, v - h), Math.hypot(u - w, v - h), Math.hypot(u, v), Math.hypot(u - w, v));
  }

  /** 画面で px の大きさに見えるときに要る絵を、取りに行く */
  load(ph: PhotoPainter, r: Renderer, px: number, wake: () => void): void {
    const lv = levelFor(px), gen = this.gen;
    const put = (c: HTMLCanvasElement) => {
      if (gen !== this.gen || this.state === "gone" || lv < this.level) return;
      if (this.img) r.gl.deleteTexture(this.img);
      this.setImage(ph.upload(c), c.width / c.height);
      this.level = lv;
      this.bytes = c.width * c.height * 5.34;
      wake();
    };
    if (!this.broken && lv > this.level && lv > this.asked) {
      this.asked = lv;
      if (this.canvas) put(fit(this.canvas, lv));
      else if (this.art.src) picture(this.art.src, lv).then(put, () => {
        if (gen !== this.gen) return;
        // もう無い写真は、色のあせた紙にする
        this.broken = true;
        wake();
      });
    }
    if (!this.signed) {
      this.signed = true;
      this.sign(r, gen, wake);
    }
  }

  /** 読めなかった写真 */
  get faded(): boolean {
    return this.broken && !this.img;
  }

  /** 写真の右下の板に、貼った人の名前をチョークで書く */
  private sign(r: Renderer, gen: number, wake: () => void): void {
    const name = this.art.signature;
    if (!name) return;
    void loadGlyphs(name).then(() => {
      if (gen !== this.gen || this.state === "gone") return;
      const L = layoutText(name, PRINT.name, 9999, handOf(this.art.hand), hash(this.art.id));
      const inks = L.chars.flatMap((c) => c.inks);
      for (const k of inks) for (let i = 0; i < k.pts.length; i += 4) k.pts[i] -= L.width;
      const b = inkBox(inks, 3);
      if (!b) return;
      this.sig = r.createInk(b, 2, true);
      segs.clear();
      for (const k of inks) segs.ink(k);
      r.addInk(this.sig, segs);
      wake();
    });
  }

  /** 名前の右上のかど (板の px)。紙の下のふちの、いちばん低い所のすぐ下 */
  get nameAt(): [number, number] {
    const s = this.sheet, c = Math.cos(s.angle), n = Math.sin(s.angle);
    const low = s.y + Math.abs(n) * s.w / 2 + c * s.h / 2;
    return [s.x + (s.w / 2) * c - (s.h / 2) * n - 2, low + 7];
  }
  /** 名前の濃さ。写真が剥がれると、いっしょに消える */
  get nameFade(): number {
    if (this.state === "enter") return Math.max(0, Math.min(1, (this.t - 0.34) / 0.2));
    return this.state === "fall" ? Math.max(0, 1 - this.t / 0.3) : this.state === "gone" ? 0 : 1;
  }

  /** 見えていない写真の絵を手放す。また見えたら取りに行く */
  dropImage(r: Renderer): void {
    if (this.img) r.gl.deleteTexture(this.img);
    this.img = null;
    this.level = this.asked = this.bytes = 0;
  }

  /** 貼る前の写真を、そのまま引き継ぐ */
  inherit(o: PhotoItem): void {
    Object.assign(this, { img: o.img, fit: o.fit, level: o.level, asked: o.asked, bytes: o.bytes, sig: o.sig, signed: o.signed, canvas: o.canvas, dev: 1 });
    o.img = null;
    o.sig = null;
  }

  /** まだ留めていない写真を動かす */
  moveTo(x: number, y: number): void {
    this.art = { ...this.art, left: x - this.art.width / 2, top: y - this.h / 2 };
    this.sheet = this.fresh();
    this.magnets = this.magnetsAt().map((m, i) => ({ ...m, fade: this.magnets[i].fade }));
  }

  private setImage(t: WebGLTexture, aspect: number): void {
    this.img = t;
    const area = 1 / this.art.ratio;
    const sx = aspect > area ? area / aspect : 1, sy = aspect > area ? 1 : aspect / area;
    this.fit = [sx, sy, (1 - sx) / 2, (1 - sy) / 2];
  }

  grab(x: number, y: number): void {
    this.state = "held";
    this.sheet.take(x, y);
  }

  drop(): void {
    this.sheet.drop();
    this.state = this.sheet.detached ? "fall" : "rest";
  }

  /** 張りきったマグネットから、紙を抜く。all なら、残りもぜんぶ */
  slipOut(all: boolean): boolean {
    let hit = false;
    this.sheet.grips.forEach((g, i) => {
      if (g.off || (!all && g.strain <= PEEL.pull)) return;
      this.sheet.release(g);
      this.magnets[i].z = 9;
      hit = true;
    });
    return hit;
  }

  /** 指を使わずに剥がす */
  fling(): void {
    for (const g of this.sheet.grips) this.sheet.release(g);
    this.sheet.push(60, -160, 420);
    this.state = "fall";
  }

  /** 動いているあいだ true。floor は、落ちきったとみなす高さ */
  tick(dt: number, floor: number): boolean {
    let busy = false;
    if ((this.img || this.broken) && this.dev < 1) {
      this.dev = Math.min(1, this.dev + dt / 0.7);
      busy = true;
    }
    if (this.state === "enter") {
      this.t += dt;
      // 板へ、すっと当てて、マグネットで留める
      const w = 15;
      const a = -w * w * this.lift - 2 * w * 0.86 * this.lv;
      this.lv += a * dt;
      this.lift += this.lv * dt;
      this.magnets.forEach((m, i) => {
        // 2 つめは、ひと呼吸おいて留める
        const k = Math.max(0, Math.min(1, (this.t - 0.26 - i * 0.12) / 0.11));
        if (m.z > 0 && k >= 1) this.clicked = true;
        m.fade = Math.min(1, k * 2.4);
        m.z = k >= 1 ? 0 : 90 * (1 - k * k);
      });
      if (this.magnets.every((m) => m.z === 0 && m.fade === 1)) {
        this.state = "rest";
        this.lift = 0;
      }
      if (this.lift < 0) {
        this.lift = 0;
        this.lv *= -0.2;
      }
      return true;
    }
    const s = this.sheet;
    if (this.state === "held" || this.state === "fall" || !s.asleep) {
      s.step(dt);
      busy = !s.asleep;
      if (s.again) {
        s.again = false;
        this.clicked = true;
      }
      const base = this.magnetsAt();
      this.magnets.forEach((m, i) => {
        const g = s.grips[i];
        if (!g.off) {
          m.x = base[i].x + g.slip[0];
          m.y = base[i].y + g.slip[1];
          const k = Math.min(1, g.strain / 26);
          m.tilt = [g.slip[0] * 0.03 * k, g.slip[1] * 0.03 * k];
          return;
        }
        // 紙が抜けると、磁石は板に吸いついて止まる
        const e = Math.exp(-dt * 26);
        if (m.z > 0 && m.z * e < 0.4) this.clicked = true;
        m.z = m.z * e < 0.4 ? 0 : m.z * e;
        m.tilt = [m.tilt[0] * e, m.tilt[1] * e];
      });
      if (this.state === "fall") {
        this.t += dt;
        if (s.minY > floor || this.t > 4) this.state = "gone";
      }
    }
    return busy || this.state === "held" || this.state === "fall";
  }

  free(ph: PhotoPainter, r: Renderer): void {
    this.mesh?.free();
    this.mesh = null;
    if (this.img) r.gl.deleteTexture(this.img);
    this.img = null;
    r.freeInk(this.sig);
    this.sig = null;
    this.level = this.asked = this.bytes = 0;
    this.signed = false;
    this.gen++;
  }
}
