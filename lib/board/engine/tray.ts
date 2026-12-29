import { CHALKS, type ChalkColor } from "@/types/article";
import type { Camera } from "./camera";
import { Program } from "./gl";
import { CHALK_RGB } from "./item";
import { MAGNET_RGB, type PhotoPainter } from "./photos";
import { picture } from "./pictures";
import type { RGB, Renderer } from "./renderer";
import * as S from "./shaders-things";

export type SlotId = ChalkColor | "eraser" | "photo";
/** 粉受けの位置。DOM のボタンに合わせて描く (画面の px) */
export type TrayLayout = { y: number; h: number; slots: { id: SlotId; x: number }[] };

type V3 = [number, number, number];
/** 円柱。c = まん中 (床が y = 0、上が負)、a = 軸、h = 半分の長さ、r = 太さの半分 */
type Rod = { c: V3; a: V3; h: number; r: number; col: RGB; wax: number; seed: number; cut?: [number, number, number, number] };

/** 影と、手に取ったチョークのために、粉受けの上にも描く高さ */
const ABOVE = 40;
/** 1 本のチョークで引ける長さ (板の px) と、いちばん短くなったときの割合 */
const LASTS = 26000;
const STUB = 0.36;
/** チョークは 63 x 11mm。1 本ぶんの幅が 57px あるときの、半分の長さと太さ */
const LONG = 25.6, THICK = 4.5;
/** 寝かたのちがい: 粉受けからのずれ (度)、置いてある奥行き、書く側が左か右か */
const LIE: [number, number, number][] = [[7, 54, -1], [-10, 42, 1], [5, 60, -1], [-6, 50, -1], [11, 45, 1]];
/** 手に取ると、書く側を左上へ向けて持ち上がる */
const TAKEN: V3 = [-0.4, -0.86, -0.3];
const KEY = "susipero:chalks";

const norm = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

export class Tray {
  layout: TrayLayout | null = null;
  private strip: Program;
  private stick: Program;
  private snap: Program;
  private lift = new Map<SlotId, { p: number; v: number }>();
  private used: Record<string, number>;
  private cam = { x: 0, y: 0, scale: 1 };
  /** 立てかけた写真の絵。届くまでは、像の出ていない紙 */
  private shots: WebGLTexture;

  constructor(private r: Renderer, private ph: PhotoPainter, redraw: () => void) {
    const gl = r.gl;
    this.shots = ph.blank;
    picture("/tex/snaps.webp", 320).then((c) => {
      if (gl.isContextLost()) return;
      this.shots = ph.upload(c);
      redraw();
    }, () => {});
    this.strip = new Program(gl, S.QUAD_VS, S.TRAY_FS, "tray");
    this.stick = new Program(gl, S.QUAD_VS, S.STICK_FS, "stick");
    this.snap = new Program(gl, S.QUAD_VS, S.SNAP_FS, "snap");
    this.used = read();
  }

  /** 書いたぶんだけ短くなる。使い切ると、新しいものが置かれる */
  wear(c: ChalkColor, len: number): void {
    const u = (this.used[c] ?? 0) + len / LASTS;
    this.used[c] = u >= 1 ? 0 : u;
  }
  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.used));
    } catch {
      // 覚えられなければ、次に開いたとき長さが戻るだけ
    }
  }

  tick(dt: number, held: SlotId | null): boolean {
    let busy = false;
    for (const s of this.layout?.slots ?? []) {
      const k = this.lift.get(s.id) ?? { p: 0, v: 0 };
      this.lift.set(s.id, k);
      const goal = s.id === held ? 1 : 0;
      const w = 2 * Math.PI / 0.26;
      k.v += (w * w * (goal - k.p) - 2 * 0.72 * w * k.v) * dt;
      k.p += k.v * dt;
      if (Math.abs(goal - k.p) < 0.002 && Math.abs(k.v) < 0.02) {
        k.p = goal;
        k.v = 0;
      } else busy = true;
    }
    return busy;
  }

  private chalk(id: ChalkColor, x: number, size: number): Rod {
    const i = CHALKS.indexOf(id), up = this.lift.get(id)?.p ?? 0;
    const [deg, z, side] = LIE[i];
    const used = this.used[id] ?? 0, h = LONG * size * (1 - (1 - STUB) * used), r = THICK * size;
    const a = (deg * Math.PI) / 180;
    const rest: V3 = [Math.cos(a) * side, 0, Math.sin(a) * side];
    const axis = norm([0, 1, 2].map((k) => rest[k] + (TAKEN[k] - rest[k]) * up) as V3);
    // 使った側の端は、紙やすりで斜めに落としたように減っている
    const roll = 0.5 + i * 0.37;
    const s = norm([axis[1] * Math.sin(roll), -Math.cos(roll) * 0.9 - axis[0] * Math.sin(roll) * 0.2, Math.sin(roll)]);
    const d = s[0] * axis[0] + s[1] * axis[1] + s[2] * axis[2];
    const across = norm([s[0] - axis[0] * d, s[1] - axis[1] * d, s[2] - axis[2] * d]);
    const tilt = 0.72 + 0.12 * Math.sin(i * 2.1);
    const m = [0, 1, 2].map((k) => axis[k] * Math.cos(tilt) + across[k] * Math.sin(tilt)) as V3;
    const deep = h * Math.cos(tilt) - r * 0.35 * Math.sin(tilt);
    return {
      c: [x, -r - up * 21, z + (44 - z) * up], a: axis, h, r, col: CHALK_RGB[id], wax: 0, seed: 0.21 + i * 0.173,
      cut: used > 0.02 ? [m[0], m[1], m[2], deep] : undefined,
    };
  }

  draw(): void {
    const t = this.layout;
    if (!t) return;
    const { r } = this;
    this.cam.x = r.vw / 2;
    this.cam.y = r.vh / 2;
    const cam = this.cam as unknown as Camera;
    const org = t.y + S.TROUGH.cap + S.TROUGH.wall;
    const chalks = t.slots.filter((s): s is { id: ChalkColor; x: number } => (CHALKS as readonly string[]).includes(s.id));
    const pitch = chalks.length > 1 ? chalks[1].x - chalks[0].x : 57;
    const size = Math.max(0.78, Math.min(1.04, pitch / 57));
    const rods = chalks.map((s) => this.chalk(s.id, s.x, size));

    // 立てかけた写真 2 枚と、これから使うマグネット
    const photo = t.slots.find((s) => s.id === "photo");
    const snap = photo && { x: photo.x, z: 40, back: 16, half: 14.5 * size, h: 35 * size };
    const rise = snap ? Math.sqrt(snap.h * snap.h - (snap.z - snap.back) ** 2) : 0;
    if (snap) {
      rods.push({ c: [snap.x - 5 * size, -1.6, 62], a: [0, -1, 0], h: 1.6, r: 4.6 * size, col: MAGNET_RGB.red, wax: 1, seed: 0.4 });
      rods.push({ c: [snap.x + 8 * size, -1.6, 55], a: [0, -1, 0], h: 1.6, r: 4.6 * size, col: MAGNET_RGB.blue, wax: 1, seed: 0.7 });
    }

    const er = t.slots.find((s) => s.id === "eraser"), away = Math.max(0, this.lift.get("eraser")?.p ?? 0);
    const wipe = er && away < 0.96 ? { x: er.x, z: 45, long: 37 * size, short: 16.5 * size } : null;

    r.blend("over");
    const p = r.lit(this.strip, cam).f("uRect", 0, t.y - ABOVE, r.vw, t.y + t.h).f("uTop", t.y, t.y + t.h)
      .f("uEr", wipe?.x ?? 0, wipe?.z ?? 0, wipe?.long ?? 0, wipe && away < 0.3 ? wipe.short : 0)
      .f("uSnA", snap ? snap.x + 3 * size : 0, snap?.z ?? 0, snap ? snap.half + 4 * size : 0, rise + (snap ? 2 : 0)).f("uSnB", snap?.back ?? 0, 0, 0, 0);
    for (let i = 0; i < 7; i++) {
      const k = rods[i];
      p.f(`uC[${i}]`, k?.c[0] ?? 0, k?.c[1] ?? 0, k?.c[2] ?? 0, k?.h ?? 0).f(`uD[${i}]`, k?.a[0] ?? 1, k?.a[1] ?? 0, k?.a[2] ?? 0, k?.r ?? 0);
      p.f(`uDye[${i}]`, ...(k?.col ?? CHALK_RGB.white));
    }
    r.quad.draw();

    if (snap) {
      const v = norm([0, rise, snap.z - snap.back]);
      const put = (dx: number, turn: number, dy: number, dz: number) => {
        const c = Math.cos(turn), s = Math.sin(turn);
        return { at: [snap.x + dx * size, dy - rise / 2, (snap.z + snap.back) / 2 + dz] as V3, U: [c, v[1] * s, v[2] * s] as V3, V: [-s, v[1] * c, v[2] * c] as V3 };
      };
      const front = put(-1, -0.045, 0, 0), rear = put(7, 0.17, -1.5, -5);
      for (const k of [rear, front]) {
        const y = org + k.at[1] + S.VIEW_K * k.at[2], pad = snap.h * 0.75;
        r.lit(this.snap, cam).f("uRect", k.at[0] - pad, y - pad, k.at[0] + pad, y + pad).f("uOrg", org)
          .f("uAt", ...k.at).f("uU", ...k.U).f("uV", ...k.V).f("uHalf", snap.half, snap.h / 2).f("uKind", k === rear ? 1 : 0)
          .f("uOver", ...front.at, k === rear ? 1 : 0).f("uOverU", ...front.U).f("uOverV", ...front.V).tex("uShots", 2, this.shots);
        r.quad.draw();
      }
    }
    if (wipe) this.ph.eraser(cam, { x: wipe.x, y: org + S.VIEW_K * wipe.z - away * 46, a: 0.05, long: wipe.long, short: wipe.short, z: 0, stand: true }, 1 - away);
    // 奥にある物から描く
    for (const k of rods.sort((a, b) => a.c[2] - b.c[2])) this.rod(cam, k, org);
  }

  private rod(cam: Camera, k: Rod, org: number): void {
    const { r } = this;
    const y = org + k.c[1] + S.VIEW_K * k.c[2], e = k.h + k.r + 2;
    const ex = Math.abs(k.a[0]) * k.h + k.r + 2, ey = Math.min(e, (Math.abs(k.a[1]) + S.VIEW_K * Math.abs(k.a[2])) * k.h + k.r * 1.2 + 2);
    r.blend("over");
    r.lit(this.stick, cam).f("uRect", k.c[0] - ex, y - ey, k.c[0] + ex, y + ey).f("uOrg", org)
      .f("uC", ...k.c, k.h).f("uD", ...k.a, k.r).f("uCut", ...(k.cut ?? [0, 0, 0, 0])).f("uCol", ...k.col).f("uSeed", k.seed).f("uWax", k.wax);
    r.quad.draw();
  }
}

function read(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Record<string, unknown> | null;
    if (v) return Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => typeof e[1] === "number" && e[1] >= 0 && e[1] < 1));
  } catch {
    // 壊れていたら新品から
  }
  return { white: 0.18, yellow: 0.42, pink: 0.08, blue: 0.55, green: 0.3 };
}
