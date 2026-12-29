import type { Camera } from "./camera";
import { Program, dispose, target, type GL, type Target } from "./gl";
import type { RGB, Renderer } from "./renderer";
import { Sheet } from "./sheet";
import * as S from "./shaders-things";

/** 写真のふちの幅と、マグネットの半径 (板の px)。四つ切りの写真 (254 x 305mm) に、30mm のマグネット */
export const PRINT = { border: 6, magnet: 10, name: 26 };

export const MAGNET_RGB: Record<string, RGB> = {
  red: [0.62, 0.032, 0.03],
  blue: [0.022, 0.115, 0.5],
  yellow: [0.8, 0.5, 0.02],
  green: [0.03, 0.29, 0.09],
  white: [0.78, 0.77, 0.73],
};

/** 黒板消し。long, short は辺の半分、a は向き、z は板からの浮き */
export type Eraser = { x: number; y: number; a: number; long: number; short: number; z: number; stand?: boolean };

export type Magnet = { x: number; y: number; z: number; tilt: [number, number]; col: RGB; fade: number };

export function printHeight(width: number, ratio: number): number {
  return PRINT.border * 2 + (width - PRINT.border * 2) * ratio;
}

/** 1 枚ぶんの網 */
export class PrintMesh {
  readonly vao: WebGLVertexArrayObject;
  private vb: WebGLBuffer;
  private ib: WebGLBuffer;
  private verts: Float32Array;
  private index: Uint16Array;
  count = 0;

  constructor(private gl: GL, sheet: Sheet) {
    const [fx, fy] = sheet.fineSize;
    this.verts = new Float32Array(fx * fy * 8);
    this.index = new Uint16Array((fx - 1) * (fy - 1) * 6);
    this.vao = gl.createVertexArray()!;
    this.vb = gl.createBuffer()!;
    this.ib = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vb);
    gl.bufferData(gl.ARRAY_BUFFER, this.verts.byteLength, gl.DYNAMIC_DRAW);
    [3, 3, 2].reduce((o, n, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, o * 4);
      return o + n;
    }, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.index.byteLength, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(null);
    this.update(sheet);
  }

  update(sheet: Sheet, lift = 0): void {
    const gl = this.gl;
    sheet.mesh(this.verts);
    if (lift) for (let i = 2; i < this.verts.length; i += 8) this.verts[i] += lift;
    this.count = sheet.order(this.verts, this.index);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vb);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.verts);
    gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, this.index);
    gl.bindVertexArray(null);
  }

  /** 影の落ちる範囲。向きと広がりの組を、いくつか合わせて */
  bounds(dirs: readonly (readonly [number, number, number])[]): [number, number, number, number] {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const v = this.verts;
    for (let i = 0; i < v.length; i += 8)
      for (const [dx, dy, wide] of dirs) {
        const z = v[i + 2], sp = z * wide + 3;
        const x = v[i] + dx * z, y = v[i + 1] + dy * z;
        x0 = Math.min(x0, x - sp); x1 = Math.max(x1, x + sp);
        y0 = Math.min(y0, y - sp); y1 = Math.max(y1, y + sp);
      }
    return [x0, y0, x1, y1];
  }

  free(): void {
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.vb);
    this.gl.deleteBuffer(this.ib);
  }
}

export class PhotoPainter {
  private print: Program;
  private rest: Program;
  private map: Program;
  private cast: Program;
  private mag: Program;
  private magSh: Program;
  private er: Program;
  private erSh: Program;
  private shadow: Target | null = null;
  /** 絵がまだ届いていない写真と、もう無い写真の、紙の色 */
  readonly blank: WebGLTexture;
  readonly faded: WebGLTexture;

  constructor(private r: Renderer) {
    const gl = r.gl;
    this.print = new Program(gl, S.PRINT_VS, S.PRINT_FS, "print");
    this.rest = new Program(gl, S.QUAD_VS, S.RESTSHADOW_FS, "restshadow");
    this.map = new Program(gl, S.SHADOWMAP_VS, S.SHADOWMAP_FS, "shadowmap");
    this.cast = new Program(gl, S.QUAD_VS, S.SHADOWDRAW_FS, "shadowdraw");
    this.mag = new Program(gl, S.QUAD_VS, S.MAGNET_FS, "magnet");
    this.magSh = new Program(gl, S.QUAD_VS, S.MAGSHADOW_FS, "magshadow");
    this.er = new Program(gl, S.QUAD_VS, S.ERASER_FS, "eraser");
    this.erSh = new Program(gl, S.QUAD_VS, S.ERSHADOW_FS, "ershadow");
    const plain = (r: number, g: number, b: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([r, g, b, 255]));
      return t;
    };
    this.blank = plain(60, 62, 60);
    this.faded = plain(203, 192, 170);
  }

  upload(src: HTMLCanvasElement): WebGLTexture {
    const gl = this.r.gl;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  restShadow(cam: Camera, s: Sheet, lift = 0): void {
    this.r.blend("mul");
    const c = this.r.sky.cast;
    const pad = 22 + (lift + 9) * Math.max(1, Math.hypot(c[0], c[1])), rr = Math.hypot(s.w, s.h) / 2 + pad;
    this.r.lit(this.rest, cam)
      .f("uRect", s.x - rr, s.y - rr, s.x + rr, s.y + rr)
      .f("uAt", s.x, s.y, Math.cos(s.angle), Math.sin(s.angle)).f("uDim", s.w, s.h, s.curl, s.top)
      .f("uLift", lift);
    this.r.quad.draw();
  }

  /** 動いている紙の影。日ざしの影はくっきり、部屋の光の影は広くぼける */
  sheetShadow(cam: Camera, m: PrintMesh): void {
    const gl = this.r.gl;
    const [cx, cy, blur] = this.r.sky.cast;
    const kinds = [[cx, cy, 0.03 + blur], [0.42, 0.55, 0.42]] as const;
    const [x0, y0, x1, y1] = m.bounds(kinds);
    const N = 512;
    this.shadow ??= target(gl, N, N, "rg8");
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.fbo);
    gl.viewport(0, 0, N, N);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.r.blend("add");
    const K = 14;
    this.map.use().f("uBox", x0, y0, x1 - x0, y1 - y0);
    gl.bindVertexArray(m.vao);
    kinds.forEach(([dx, dy, wide], n) => {
      this.map.f("uStep", n ? 0 : 1 / K, n ? 1 / K : 0);
      for (let i = 0; i < K; i++) {
        const a = i * 2.39996, q = Math.sqrt((i + 0.5) / K) * wide;
        this.map.f("uDir", dx + Math.cos(a) * q, dy + Math.sin(a) * q);
        gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
      }
    });
    this.r.begin();
    this.r.blend("mul");
    this.r.lit(this.cast, cam).f("uRect", x0, y0, x1, y1).tex("uMap", 2, this.shadow.tex);
    this.r.quad.draw();
  }

  sheet(cam: Camera, s: Sheet, m: PrintMesh, img: WebGLTexture | null, fit: [number, number, number, number], dev: number, imgH: number): void {
    const gl = this.r.gl;
    this.r.blend("over");
    this.r.lit(this.print, cam)
      .f("uPrint", s.w, s.h, PRINT.border, imgH).f("uFit", ...fit)
      .f("uDev", img ? dev : 0).tex("uImg", 2, img ?? this.blank);
    gl.bindVertexArray(m.vao);
    gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
  }

  magnet(cam: Camera, g: Magnet, size: number = PRINT.magnet): void {
    const c = this.r.sky.cast;
    const R = size * (1 + g.z / 900);
    const pad = R + 10 + (g.z + 6) * Math.max(1, Math.hypot(c[0], c[1]));
    this.r.blend("mul");
    this.r.lit(this.magSh, cam).f("uRect", g.x - pad, g.y - pad, g.x + pad, g.y + pad)
      .f("uAt", g.x, g.y, R, g.z).f("uFade", g.fade);
    this.r.quad.draw();
    this.r.blend("over");
    const y = g.y - g.z * 0.35;
    this.r.lit(this.mag, cam).f("uRect", g.x - R - 2, y - R - 2, g.x + R + 2, y + R + 2)
      .f("uAt", g.x, y, R, g.z).f("uCol", ...g.col).f("uTilt", ...g.tilt).f("uFade", g.fade);
    this.r.quad.draw();
  }

  /** 黒板消し。板に当てているときは正面から、粉受けにあるときは手前上から見る */
  eraser(cam: Camera, e: Eraser, fade = 1): void {
    const R = Math.hypot(e.long, e.short), tall = (e.short / 17) * 27;
    if (!e.stand) {
      const c = this.r.sky.cast, pad = R + 14 + (tall + e.z) * Math.max(0.4, Math.hypot(c[0], c[1]));
      this.r.blend("mul");
      this.r.lit(this.erSh, cam).f("uRect", e.x - pad, e.y - pad, e.x + pad, e.y + pad)
        .f("uAt", e.x, e.y, e.a, e.z).f("uHalf", e.long, e.short).f("uFade", fade);
      this.r.quad.draw();
    }
    this.r.blend("over");
    // 板の上では、画面のまん中から離れるほど横の面が見える。手で少し起こしているぶん、下の面も見える
    const eye = e.stand ? [0, -S.VIEW_K, 1] : [(cam.x - e.x) * cam.scale / 900, (cam.y - e.y) * cam.scale / 900 + 0.2, 1];
    const pad = R + 3 + (e.stand ? tall * 0.7 : tall * Math.hypot(eye[0], eye[1]));
    this.r.lit(this.er, cam).f("uFade", fade).f("uRect", e.x - pad, e.y - pad, e.x + pad, e.y + pad)
      .f("uAt", e.x, e.y, e.a, e.z).f("uHalf", e.long, e.short).f("uStand", e.stand ? 1 : 0).f("uEye", eye[0], eye[1], eye[2]);
    this.r.quad.draw();
  }

  free(): void {
    dispose(this.r.gl, this.shadow);
    this.shadow = null;
  }
}
