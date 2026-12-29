// WebGL2 の薄い下回り。ここに黒板の知識は入れない。

export type GL = WebGL2RenderingContext;

export class Program {
  readonly id: WebGLProgram;
  private loc = new Map<string, WebGLUniformLocation | null>();

  constructor(private gl: GL, vs: string, fs: string, name: string) {
    const make = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, `#version 300 es\nprecision highp float;\nprecision highp int;\n${src}`);
      gl.compileShader(s);
      return s;
    };
    const v = make(gl.VERTEX_SHADER, vs);
    const f = make(gl.FRAGMENT_SHADER, fs);
    this.id = gl.createProgram()!;
    gl.attachShader(this.id, v);
    gl.attachShader(this.id, f);
    gl.linkProgram(this.id);
    if (!gl.getProgramParameter(this.id, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`${name}: ${gl.getShaderInfoLog(v) || ""} ${gl.getShaderInfoLog(f) || ""} ${gl.getProgramInfoLog(this.id) || ""}`);
    }
    gl.deleteShader(v);
    gl.deleteShader(f);
  }

  private at(n: string) {
    let l = this.loc.get(n);
    if (l === undefined) {
      l = this.gl.getUniformLocation(this.id, n);
      this.loc.set(n, l);
    }
    return l;
  }

  use(): this {
    this.gl.useProgram(this.id);
    return this;
  }
  f(n: string, ...v: number[]): this {
    const l = this.at(n);
    if (v.length === 1) this.gl.uniform1f(l, v[0]);
    else if (v.length === 2) this.gl.uniform2f(l, v[0], v[1]);
    else if (v.length === 3) this.gl.uniform3f(l, v[0], v[1], v[2]);
    else this.gl.uniform4f(l, v[0], v[1], v[2], v[3]);
    return this;
  }
  i(n: string, v: number): this {
    this.gl.uniform1i(this.at(n), v);
    return this;
  }
  tex(n: string, unit: number, t: WebGLTexture): this {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, t);
    this.gl.uniform1i(this.at(n), unit);
    return this;
  }
}

export type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number; bytes: number };

type Fmt = "r8" | "rg8" | "rgba8";

export function target(gl: GL, w: number, h: number, fmt: Fmt, opt: { mips?: boolean; repeat?: boolean; nearest?: boolean } = {}): Target {
  const tex = gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const [inner, bpp] = fmt === "r8" ? [gl.R8, 1] : fmt === "rg8" ? [gl.RG8, 2] : [gl.RGBA8, 4];
  const levels = opt.mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
  gl.texStorage2D(gl.TEXTURE_2D, levels, inner, w, h);
  const wrap = opt.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, opt.nearest ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, opt.mips ? gl.LINEAR_MIPMAP_LINEAR : opt.nearest ? gl.NEAREST : gl.LINEAR);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return { tex, fbo, w, h, bytes: Math.round(w * h * bpp * (opt.mips ? 1.34 : 1)) };
}

export function mips(gl: GL, t: Target): void {
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, t.tex);
  gl.generateMipmap(gl.TEXTURE_2D);
}

export function dispose(gl: GL, t: Target | null | undefined): void {
  if (!t) return;
  gl.deleteFramebuffer(t.fbo);
  gl.deleteTexture(t.tex);
}

export function into(gl: GL, t: Target): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
  gl.viewport(0, 0, t.w, t.h);
}

/** 三角形をならべただけの形。layout は、1 点の中身の数 */
export class Soup {
  private vao: WebGLVertexArrayObject;
  private buf: WebGLBuffer;
  private stride: number;
  private cap = 0;

  constructor(private gl: GL, layout: number[]) {
    this.stride = layout.reduce((a, b) => a + b, 0);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    let o = 0;
    layout.forEach((n, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, this.stride * 4, o * 4);
      o += n;
    });
    gl.bindVertexArray(null);
  }

  draw(d: Float32Array): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    if (d.byteLength > this.cap) {
      this.cap = Math.ceil(d.byteLength * 1.5);
      gl.bufferData(gl.ARRAY_BUFFER, this.cap, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, d.length / this.stride);
  }
}

/** -1..1 の四角 1 枚。インスタンスを足すときは attribs で列を並べる */
export class Batch {
  readonly vao: WebGLVertexArrayObject;
  private buf: WebGLBuffer | null = null;
  private cap = 0;

  constructor(private gl: GL, private layout: number[] = []) {
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const q = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, q);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    if (layout.length) {
      this.buf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      const stride = layout.reduce((a, b) => a + b, 0) * 4;
      let o = 0;
      layout.forEach((n, i) => {
        gl.enableVertexAttribArray(i + 1);
        gl.vertexAttribPointer(i + 1, n, gl.FLOAT, false, stride, o * 4);
        gl.vertexAttribDivisor(i + 1, 1);
        o += n;
      });
    }
    gl.bindVertexArray(null);
  }

  get stride(): number {
    return this.layout.reduce((a, b) => a + b, 0);
  }

  /** 何番めの形から描くか */
  private first = 0;
  private from(first: number): void {
    if (first === this.first) return;
    const gl = this.gl, stride = this.stride * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    let o = first * stride;
    this.layout.forEach((n, i) => {
      gl.vertexAttribPointer(i + 1, n, gl.FLOAT, false, stride, o);
      o += n * 4;
    });
    this.first = first;
  }

  data(d: Float32Array, dynamic = true): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    if (d.byteLength > this.cap) {
      this.cap = Math.ceil(d.byteLength * 1.5);
      gl.bufferData(gl.ARRAY_BUFFER, this.cap, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d);
  }

  draw(count = 1, first = 0): void {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    this.from(first);
    if (this.layout.length) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    else gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
