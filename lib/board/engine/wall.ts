import { brushSheet, drawBrush, SHEET as HANSHI } from "@/lib/ink/brush";
import { loadGlyphs } from "../glyphs";
import { rng } from "../random";
import { BOARD, CAMERA } from "../tuning";
import type { Bounds, Camera } from "./camera";
import { Program, type Target } from "./gl";
import type { Renderer } from "./renderer";
import { QUAD_VS } from "./shaders";
import { CEIL_FS, CLOCK_FS, HANSHI_FS, SPEAKER_FS } from "./shaders-wall";

/** 習字で書いて貼ってあることば。1 枚に 1 字 */
const WORDS = "みんなの黒板";
/** 6 人で 1 字ずつ書いた。読みやすい字の人を選んである */
const SEEDS = [150, 106, 118, 218, 150, 118];
const BIG = 1.34;
/** 壁の物の場所。x は、はじめの板のまん中から。y は、枠の上のふちから上へ (板の px) */
const PLACE = {
  hanshi: { x: 0, y: 330, gap: 13 },
  clock: { x: 745, y: 338, r: 116 },
  speaker: { x: -745, y: 338, w: 130, h: 94 },
};
/** 目の高さ。板の下のふちから 65cm 上 */
const EYE = 433;

/** 黒板の上の壁と天井にある物。広く見わたしたときにだけ目に入るので、はじめて要るときに用意する */
export class Wall {
  private p: { ceil: Program; clock: Program; speaker: Program; hanshi: Program } | null = null;
  private face: Target | null = null;
  private ink: Target | null = null;
  private asked = false;

  /** ready は、貼り紙の字がそろったときに呼ばれる */
  constructor(private r: Renderer, private ready: () => void) {}

  draw(cam: Camera, b: Bounds, now: Date): void {
    const { r } = this;
    const top = b.top - BOARD.frame, [x0, y0] = cam.toWorld(0, 0), [x1] = cam.toWorld(r.vw, 0);
    // いちばん下にある物の下のはしより上が見えていなければ、何もしない
    if (y0 > top - PLACE.hanshi.y + HANSHI.h / 3 + 12) return;
    const p = (this.p ??= this.make());
    if (!this.face) {
      this.face = this.dial();
      r.begin();
    }
    const cx = (BOARD.left + BOARD.right) / 2, on = r.sky.lamp[0] / 0.6;

    r.blend("over");
    const ceil = top - BOARD.ceiling;
    if (y0 < ceil + 300) {
      r.lit(p.ceil, cam).f("uRect", x0, y0, x1, ceil + 300).f("uCeil", ceil).f("uOn", on)
        .f("uEye", cam.x, b.bottom - EYE, CAMERA.eye / cam.scale);
      r.quad.draw();
    }

    const c = PLACE.clock, s = PLACE.speaker, h = PLACE.hanshi;
    const sees = (x: number, y: number, w: number) => r.sees(cam, [x - w, y - w, x + w, y + w], 60);
    if (this.face && sees(cx + c.x, top - c.y, c.r)) {
      const min = now.getMinutes(), hour = (now.getHours() % 12) + min / 60;
      this.at(r.lit(p.clock, cam), cx + c.x, top - c.y, c.r, c.r, 70).f("uAt", cx + c.x, top - c.y, c.r)
        .f("uHands", (hour / 6) * Math.PI, (min / 30) * Math.PI).tex("uFace", 2, this.face.tex);
      r.quad.draw();
    }
    if (sees(cx + s.x, top - s.y, s.w)) {
      this.at(r.lit(p.speaker, cam), cx + s.x, top - s.y, s.w, s.h, 160).f("uAt", cx + s.x, top - s.y, s.w, s.h);
      r.quad.draw();
    }
    if (!this.ink) {
      this.write();
      return;
    }
    const q = rng(77), w = HANSHI.w / 1.5, tall = HANSHI.h / 1.5, n = WORDS.length;
    for (let i = 0; i < n; i++) {
      const x = cx + h.x + (i - (n - 1) / 2) * (w + h.gap) + (q() - 0.5) * 4, y = top - h.y + (q() - 0.5) * 6, a = (q() - 0.5) * 0.026, z0 = 2 + q() * 7, z1 = 2 + q() * 7;
      if (!sees(x, y, tall / 2)) continue;
      this.at(r.lit(p.hanshi, cam), x, y, w / 2, tall / 2, 30).f("uAt", x, y, Math.cos(a), Math.sin(a))
        .f("uDim", w / 2, tall / 2, z0, z1).f("uCell", i / n, 0, (i + 1) / n, 1).tex("uInk", 2, this.ink.tex);
      r.quad.draw();
    }
  }

  private at(p: Program, x: number, y: number, w: number, h: number, pad: number): Program {
    return p.f("uRect", x - w - pad, y - h - pad, x + w + pad, y + h + pad);
  }

  private make() {
    const mk = (fs: string, n: string) => new Program(this.r.gl, QUAD_VS, fs, n);
    return { ceil: mk(CEIL_FS, "ceil"), clock: mk(CLOCK_FS, "clock"), speaker: mk(SPEAKER_FS, "speaker"), hanshi: mk(HANSHI_FS, "hanshi") };
  }

  /** 文字盤の数字と目盛り */
  private dial(): Target | null {
    const R = PLACE.clock.r;
    return this.r.printed(R * 2, R * 2, 2, (g) => {
      g.translate(R, R);
      for (let i = 0; i < 60; i++) {
        const five = i % 5 === 0;
        g.save();
        g.rotate((i / 30) * Math.PI);
        g.fillRect(five ? -2.1 : -0.75, -R * 0.862, five ? 4.2 : 1.5, five ? 9.5 : 5.5);
        g.restore();
      }
      g.font = `600 ${R * 0.21}px "Helvetica Neue",Helvetica,Arial,sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "alphabetic";
      for (let i = 1; i <= 12; i++) {
        const a = (i / 6) * Math.PI;
        g.fillText(String(i), Math.sin(a) * R * 0.655, -Math.cos(a) * R * 0.655 + R * 0.075);
      }
    });
  }

  /** 1 枚に 1 字ずつ、筆で書く */
  private write(): void {
    if (this.asked) return;
    this.asked = true;
    void loadGlyphs(WORDS).then(() => {
      const n = WORDS.length, k = 1 / 1.5;
      this.ink = this.r.printed(HANSHI.w * k * n, HANSHI.h * k, 1.25, (g) => {
        g.scale(k, k);
        [...WORDS].forEach((ch, i) => {
          g.save();
          // 名前を書く場所は要らないので、まん中に大きく
          g.translate(HANSHI.w * (i + 0.5), HANSHI.h / 2);
          g.scale(BIG, BIG);
          g.translate(-131, -166);
          drawBrush(g, brushSheet(ch, "", SEEDS[i]), 0, Infinity, "#fff");
          g.restore();
        });
      });
      this.ready();
    });
  }
}
