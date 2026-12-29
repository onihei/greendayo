import { PEEL, SHEET } from "../tuning";
import { rng } from "../random";

/** 留めている所 (紙の上の割合) と半径 */
export type Hold = { u: number; v: number; r: number };
/** 1 つのマグネットと、その下の紙の点 */
type Grip = Hold & {
  pins: number[];
  /** 引かれてマグネットがずれた量 */
  slip: [number, number];
  /** 紙が張っている強さ (px)。きしむ音とマグネットの傾きに使う */
  strain: number;
  /** 紙が抜けた */
  off: boolean;
  /** つまんだ所から、ここまでの紙の長さ */
  reach: number;
};

/** 1 枚の写真。ふだんは板に沿って留まっていて、つままれると紙として動く */
export class Sheet {
  readonly nx: number;
  readonly ny: number;
  readonly n: number;
  /** 位置 x, y, 手前への浮き z */
  readonly pos: Float32Array;
  private prev: Float32Array;
  private vel: Float32Array;
  private inv: Float32Array;
  private rest: Float32Array;
  private links: Int32Array;
  private linkLen: Float32Array;
  private bends: Int32Array;
  private bendLen: Float32Array;
  private struts: Int32Array;
  private strutMin: Float32Array;
  readonly grips: Grip[];
  private pinAt: Float32Array;
  private grab: { p: number; off: [number, number, number]; x: number; y: number; z: number } | null = null;
  private wind = rng(9);
  private t = 0;

  /** 抜けた紙が戻って、また留まったときに 1 度だけ立つ */
  again = false;
  /** 動きが止まったら true。貼ってあるだけの写真は、触られるまで計算しない */
  asleep = true;
  /** 留まったまま手を離してからの秒 */
  private quiet = 0;

  constructor(
    readonly x: number,
    readonly y: number,
    readonly w: number,
    readonly h: number,
    readonly angle: number,
    readonly curl: number,
    holds: readonly Hold[],
  ) {
    this.grips = holds.map((h) => ({ ...h, pins: [], slip: [0, 0], strain: 0, off: false, reach: 0 }));
    this.nx = Math.max(6, Math.round(w / SHEET.cell)) + 1;
    this.ny = Math.max(6, Math.round(h / SHEET.cell)) + 1;
    this.n = this.nx * this.ny;
    const { nx, ny, n } = this;
    this.pos = new Float32Array(n * 3);
    this.prev = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.inv = new Float32Array(n).fill(1);
    this.rest = new Float32Array(n * 3);
    this.pinAt = new Float32Array(n * 3);
    const c = Math.cos(angle), s = Math.sin(angle);
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const u = i / (nx - 1), v = j / (ny - 1), o = (j * nx + i) * 3;
        const lx = (u - 0.5) * w, ly = (v - 0.5) * h;
        this.rest[o] = x + lx * c - ly * s;
        this.rest[o + 1] = y + lx * s + ly * c;
        this.rest[o + 2] = this.restZ(u, v);
      }
    this.pos.set(this.rest);
    const link: number[] = [], ll: number[] = [], bend: number[] = [], bl: number[] = [];
    const hx = w / (nx - 1), hy = h / (ny - 1), hd = Math.hypot(hx, hy);
    const id = (i: number, j: number) => j * nx + i;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        if (i + 1 < nx) { link.push(id(i, j), id(i + 1, j)); ll.push(hx); }
        if (j + 1 < ny) { link.push(id(i, j), id(i, j + 1)); ll.push(hy); }
        if (i + 1 < nx && j + 1 < ny) {
          link.push(id(i, j), id(i + 1, j + 1), id(i + 1, j), id(i, j + 1));
          ll.push(hd, hd);
        }
        if (i + 2 < nx) { bend.push(id(i, j), id(i + 2, j)); bl.push(hx * 2); }
        if (j + 2 < ny) { bend.push(id(i, j), id(i, j + 2)); bl.push(hy * 2); }
        if (i + 2 < nx && j + 2 < ny) {
          bend.push(id(i, j), id(i + 2, j + 2), id(i + 2, j), id(i, j + 2));
          bl.push(hd * 2, hd * 2);
        }
      }
    // 写真の紙は、きつくは丸まらない。離れた 2 点が、いちばん小さい半径で丸めたときの弦より近づかないようにする
    const strut: number[] = [], sm: number[] = [];
    const least = (len: number) => {
      const R = SHEET.radius + len * 0.22;
      return len >= Math.PI * R ? 2 * R : 2 * R * Math.sin(len / (2 * R));
    };
    const add = (a: number, b: number, len: number) => {
      strut.push(a, b);
      sm.push(least(len));
    };
    for (const k of [2, 4, 8, 16])
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          if (k > 4 && (i % 2 || j % 2)) continue;
          if (i + k < nx) add(id(i, j), id(i + k, j), hx * k);
          if (j + k < ny) add(id(i, j), id(i, j + k), hy * k);
          if (i + k < nx && j + k < ny) {
            add(id(i, j), id(i + k, j + k), hd * k);
            add(id(i + k, j), id(i, j + k), hd * k);
          }
        }
    this.struts = Int32Array.from(strut);
    this.strutMin = Float32Array.from(sm);
    this.links = Int32Array.from(link);
    this.linkLen = Float32Array.from(ll);
    this.bends = Int32Array.from(bend);
    this.bendLen = Float32Array.from(bl);
    this.pin();
  }

  /** 留めている高さ (紙の上の割合) */
  get top(): number {
    return this.grips[0].v;
  }
  /** どのマグネットからも抜けた */
  get detached(): boolean {
    return this.grips.every((g) => g.off);
  }
  /** いちばん張っている所の強さ */
  get strain(): number {
    return this.grips.reduce((m, g) => (g.off ? m : Math.max(m, g.strain)), 0);
  }

  /** 留まっているときの浮き。下へ行くほど、角ほど、少し反る */
  restZ(u: number, v: number): number {
    const d = Math.max(0, (v - this.top - 0.12) / (1 - this.top - 0.12));
    const e = Math.abs(u * 2 - 1);
    return 0.6 + this.curl * d * d * (3.5 + 9 * e * e);
  }

  private pin(): void {
    const { nx, ny } = this;
    for (const g of this.grips) {
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const dx = (i / (nx - 1) - g.u) * this.w, dy = (j / (ny - 1) - g.v) * this.h;
          if (dx * dx + dy * dy <= g.r * g.r) g.pins.push(j * nx + i);
        }
      if (!g.pins.length) g.pins.push(Math.round(g.v * (ny - 1)) * nx + Math.round(g.u * (nx - 1)));
      for (const p of g.pins) {
        this.inv[p] = 0;
        this.pinAt.set(this.rest.subarray(p * 3, p * 3 + 3), p * 3);
      }
    }
  }

  /** (x, y) の近くをつまむ */
  take(x: number, y: number): void {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.n; i++) {
      const d = Math.hypot(this.pos[i * 3] - x, this.pos[i * 3 + 1] - y);
      if (d < bd && this.inv[i] > 0) { bd = d; best = i; }
    }
    // つまむのは 1 点。紙はそこを軸に、向きを自由に変えられる
    const o = best * 3;
    this.grab = { p: best, x, y, z: 0, off: [this.pos[o] - x, this.pos[o + 1] - y, this.pos[o + 2]] };
    for (const g of this.grips) {
      const c = g.pins[0] * 3;
      g.reach = Math.hypot(this.rest[o] - this.rest[c], this.rest[o + 1] - this.rest[c + 1]);
      g.strain = 0;
    }
    this.asleep = false;
  }

  /** つまんだ所を (x, y, z) へ引く */
  pull(x: number, y: number, z: number): void {
    if (!this.grab) return;
    this.grab.x = x;
    this.grab.y = y;
    this.grab.z = z;
    this.quiet = 0;
    this.asleep = false;
  }

  get held(): boolean {
    return this.grab !== null;
  }

  drop(): void {
    this.grab = null;
    this.asleep = false;
  }

  /** マグネットの下から抜く */
  release(g: Grip): void {
    if (g.off) return;
    g.off = true;
    for (const p of g.pins) this.inv[p] = 1;
    this.asleep = false;
  }

  /** 風などで、全体に速さを足す */
  push(vx: number, vy: number, vz: number): void {
    for (let i = 0; i < this.n; i++) {
      this.vel[i * 3] += vx;
      this.vel[i * 3 + 1] += vy;
      this.vel[i * 3 + 2] += vz * (0.7 + 0.6 * ((i % this.nx) / this.nx));
    }
    this.asleep = false;
  }

  step(dt: number): void {
    if (this.asleep) return;
    const { pos, prev, vel, inv, n, nx, ny } = this;
    const sub = SHEET.substeps;
    const h = dt / sub;
    this.t += dt;
    // 留まっている写真は、手を離すと磁石に押さえられて止まる。重さが残ったままだと、垂れた形でつり合って眠らない
    const weight = SHEET.gravity * (this.grab || this.detached ? 1 : Math.max(0, 1 - this.quiet / 0.45));
    const aBend = (0.0000032 / Math.max(0.02, SHEET.bend)) / (h * h);
    const g = this.grab;
    let gx = 0, gy = 0, gz = 0;
    const over = this.grips.map(() => 0);
    if (g) {
      gx = g.x + g.off[0]; gy = g.y + g.off[1]; gz = g.z + g.off[2];
      // 紙は伸びない。留まっている所から届く先までしか動かせず、余った引きが「張り」になる。
      // 2 か所で留まっているあいだは、近いほうから先に張る
      for (let round = 0; round < 3; round++)
        this.grips.forEach((k, n) => {
          if (k.off) return;
          const c = k.pins[0] * 3;
          const cx = this.pinAt[c] + k.slip[0], cy = this.pinAt[c + 1] + k.slip[1];
          const dx = gx - cx, dy = gy - cy, l = Math.hypot(dx, dy, gz);
          const m = k.reach * 0.996;
          if (l <= m) return;
          if (!round) over[n] = l - m;
          gx = cx + (dx * m) / l; gy = cy + (dy * m) / l; gz = (gz * m) / l;
        });
    }
    for (let s = 0; s < sub; s++) {
      // 面の向きごとに、空気の重さを変える。平らに落ちるときは遅く、縦に滑るときは速い
      const kn = Math.exp(-SHEET.drag * h), kt = Math.exp(-SHEET.slip * h);
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const p = j * nx + i, o = p * 3;
          if (inv[p] === 0) continue;
          const l = (i > 0 ? p - 1 : p) * 3, r = (i < nx - 1 ? p + 1 : p) * 3;
          const u = (j > 0 ? p - nx : p) * 3, d = (j < ny - 1 ? p + nx : p) * 3;
          const ax = pos[r] - pos[l], ay = pos[r + 1] - pos[l + 1], az = pos[r + 2] - pos[l + 2];
          const bx = pos[d] - pos[u], by = pos[d + 1] - pos[u + 1], bz = pos[d + 2] - pos[u + 2];
          let mx = ay * bz - az * by, my = az * bx - ax * bz, mz = ax * by - ay * bx;
          const ml = Math.hypot(mx, my, mz) || 1;
          mx /= ml; my /= ml; mz /= ml;
          vel[o + 1] += weight * h;
          const vn = vel[o] * mx + vel[o + 1] * my + vel[o + 2] * mz;
          const f = (kn - kt) * vn;
          vel[o] = vel[o] * kt + mx * f;
          vel[o + 1] = vel[o + 1] * kt + my * f;
          vel[o + 2] = vel[o + 2] * kt + mz * f;
          prev[o] = pos[o]; prev[o + 1] = pos[o + 1]; prev[o + 2] = pos[o + 2];
          pos[o] += vel[o] * h; pos[o + 1] += vel[o + 1] * h; pos[o + 2] += vel[o + 2] * h;
        }
      this.solve(this.links, this.linkLen, 0);
      this.solve(this.bends, this.bendLen, aBend);
      this.prop(this.struts, this.strutMin);
      this.solve(this.links, this.linkLen, 0);
      if (g) {
        // 指の動きに、ほんの少し遅れて付いてくる (0.012 秒)
        const o = g.p * 3, f = 1 - Math.exp(-h / 0.012);
        pos[o] += (gx - pos[o]) * f; pos[o + 1] += (gy - pos[o + 1]) * f; pos[o + 2] += (gz - pos[o + 2]) * f;
      }
      for (const k of this.grips)
        if (!k.off)
          for (const p of k.pins) {
            pos[p * 3] = this.pinAt[p * 3] + k.slip[0];
            pos[p * 3 + 1] = this.pinAt[p * 3 + 1] + k.slip[1];
            pos[p * 3 + 2] = this.pinAt[p * 3 + 2];
          }
      for (let p = 0; p < n; p++) {
        if (inv[p] === 0) continue;
        const o = p * 3;
        // 板は通り抜けない。触れているところは板とこすれる
        if (pos[o + 2] < 0.6) {
          pos[o + 2] = 0.6;
          const rub = this.detached ? 0.04 : 0.3;
          pos[o] -= (pos[o] - prev[o]) * rub;
          pos[o + 1] -= (pos[o + 1] - prev[o + 1]) * rub;
        }
        vel[o] = (pos[o] - prev[o]) / h;
        vel[o + 1] = (pos[o + 1] - prev[o + 1]) / h;
        vel[o + 2] = (pos[o + 2] - prev[o + 2]) / h;
      }
    }
    this.grips.forEach((k, n) => {
      k.strain += (over[n] - k.strain) * Math.min(1, dt * 26);
      if (k.off || !this.grab || k.strain <= PEEL.strain) return;
      const c = k.pins[0] * 3;
      const dx = this.grab.x - pos[c], dy = this.grab.y - pos[c + 1], l = Math.hypot(dx, dy) || 1;
      const f = Math.min(1, (k.strain - PEEL.strain) / (PEEL.pull - PEEL.strain));
      const go = 9 * f * f;
      k.slip[0] += ((dx / l) * go - k.slip[0]) * Math.min(1, dt * 14);
      k.slip[1] += ((dy / l) * go - k.slip[1]) * Math.min(1, dt * 14);
    });
    if (!this.grab) this.calm(dt);
  }

  /** 手を離したあと。留まったままなら、もとの形へ戻って眠る */
  private calm(dt: number): void {
    const { pos, vel, rest, inv, n } = this;
    if (this.detached) {
      // ひらひらさせる、ごく弱い乱れ
      const a = (this.wind() - 0.5) * 60;
      for (let i = 0; i < n; i++) vel[i * 3 + 2] += a * dt * (((i % this.nx) / this.nx) * 2 - 1);
      return;
    }
    this.quiet += dt;
    // だんだん強く戻す。弱いままだと、曲げの力とつり合って、いつまでも止まらない
    const k = 1 - Math.exp(-dt * (7 + 34 * Math.max(0, this.quiet - 0.4)));
    const damp = Math.exp(-dt * 6);
    let far = 0;
    for (const g of this.grips) {
      g.slip[0] *= damp;
      g.slip[1] *= damp;
      if (!g.off) continue;
      // 片方だけ抜けた紙は、戻ってきたらまたマグネットの下に入る
      const near = g.pins.every((p) => Math.hypot(pos[p * 3] - rest[p * 3], pos[p * 3 + 1] - rest[p * 3 + 1], pos[p * 3 + 2] - rest[p * 3 + 2]) < 3);
      if (!near) continue;
      g.off = false;
      for (const p of g.pins) inv[p] = 0;
      this.again = true;
    }
    for (let p = 0; p < n; p++) {
      if (inv[p] === 0) continue;
      for (let c = 0; c < 3; c++) {
        const o = p * 3 + c;
        const e = rest[o] - pos[o], near = pos[p * 3 + 2] < 40;
        if (near) pos[o] += e * k;
        // 戻したあとの、残りの隔たりを見る
        far = Math.max(far, Math.abs(e) * (near ? 1 - k : 1));
        vel[o] *= damp;
      }
    }
    // 0.5px は、ふつうの見え方で画面の 0.3px。ここで形をそろえても、目には分からない
    if (far < 0.12 || (this.quiet > 0.8 && far < 0.5)) {
      pos.set(rest);
      vel.fill(0);
      for (const g of this.grips) {
        g.slip = [0, 0];
        if (g.off) this.again = true;
        g.off = false;
        for (const p of g.pins) inv[p] = 0;
      }
      this.asleep = true;
    }
  }

  private solve(idx: Int32Array, len: Float32Array, alpha: number): void {
    const { pos, inv } = this;
    for (let k = 0; k < len.length; k++) {
      const a = idx[k * 2], b = idx[k * 2 + 1];
      const wa = inv[a], wb = inv[b];
      if (wa + wb === 0) continue;
      const i = a * 3, j = b * 3;
      const dx = pos[j] - pos[i], dy = pos[j + 1] - pos[i + 1], dz = pos[j + 2] - pos[i + 2];
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
      const f = (l - len[k]) / (wa + wb + alpha) / l;
      pos[i] += dx * f * wa; pos[i + 1] += dy * f * wa; pos[i + 2] += dz * f * wa;
      pos[j] -= dx * f * wb; pos[j + 1] -= dy * f * wb; pos[j + 2] -= dz * f * wb;
    }
  }

  /** min より近づいた 2 点を押し戻す (離れるのは自由) */
  private prop(idx: Int32Array, min: Float32Array): void {
    const { pos, inv } = this;
    for (let k = 0; k < min.length; k++) {
      const a = idx[k * 2], b = idx[k * 2 + 1];
      const i = a * 3, j = b * 3;
      const dx = pos[j] - pos[i], dy = pos[j + 1] - pos[i + 1], dz = pos[j + 2] - pos[i + 2];
      const q = dx * dx + dy * dy + dz * dz, m = min[k];
      if (q >= m * m) continue;
      const wa = inv[a], wb = inv[b];
      if (wa + wb === 0) continue;
      const l = Math.sqrt(q) || 1e-6;
      const f = (l - m) / (wa + wb) / l;
      pos[i] += dx * f * wa; pos[i + 1] += dy * f * wa; pos[i + 2] += dz * f * wa;
      pos[j] -= dx * f * wb; pos[j + 1] -= dy * f * wb; pos[j + 2] -= dz * f * wb;
    }
  }

  /** まん中の高さ (画面の外へ落ちきったかを見る) */
  get minY(): number {
    let y = Infinity;
    for (let i = 0; i < this.n; i++) y = Math.min(y, this.pos[i * 3 + 1]);
    return y;
  }

  /** 計算の目を 3 倍に細かくして、描くための網にする。[x y z nx ny nz u v] の並び */
  static readonly FINE = 3;
  get fineSize(): [number, number] {
    return [(this.nx - 1) * Sheet.FINE + 1, (this.ny - 1) * Sheet.FINE + 1];
  }

  mesh(out: Float32Array): void {
    const { nx, ny, pos } = this;
    const F = Sheet.FINE;
    const [fx, fy] = this.fineSize;
    const ci = (v: number, m: number) => (v < 0 ? 0 : v > m ? m : v);
    const wt = (t: number) => [((2 - t) * t - 1) * t * 0.5, ((3 * t - 5) * t * t + 2) * 0.5, (((4 - 3 * t) * t + 1) * t) * 0.5, ((t - 1) * t * t) * 0.5];
    const W = Array.from({ length: F }, (_, i) => wt(i / F));
    for (let j = 0; j < fy; j++) {
      const cj = Math.min(ny - 2, Math.floor(j / F)), wj = j === fy - 1 ? [0, 0, 1, 0] : W[j - cj * F];
      for (let i = 0; i < fx; i++) {
        const cx = Math.min(nx - 2, Math.floor(i / F)), wi = i === fx - 1 ? [0, 0, 1, 0] : W[i - cx * F];
        let x = 0, y = 0, z = 0;
        for (let b = 0; b < 4; b++) {
          const row = ci(cj + b - 1, ny - 1) * nx;
          if (wj[b] === 0) continue;
          for (let a = 0; a < 4; a++) {
            const w = wi[a] * wj[b];
            if (w === 0) continue;
            const o = (row + ci(cx + a - 1, nx - 1)) * 3;
            x += pos[o] * w; y += pos[o + 1] * w; z += pos[o + 2] * w;
          }
        }
        const o = (j * fx + i) * 8;
        out[o] = x; out[o + 1] = y; out[o + 2] = z;
        out[o + 6] = i / (fx - 1); out[o + 7] = j / (fy - 1);
      }
    }
    for (let j = 0; j < fy; j++)
      for (let i = 0; i < fx; i++) {
        const l = (j * fx + Math.max(0, i - 1)) * 8, r = (j * fx + Math.min(fx - 1, i + 1)) * 8;
        const u = (Math.max(0, j - 1) * fx + i) * 8, d = (Math.min(fy - 1, j + 1) * fx + i) * 8;
        const ax = out[r] - out[l], ay = out[r + 1] - out[l + 1], az = out[r + 2] - out[l + 2];
        const bx = out[d] - out[u], by = out[d + 1] - out[u + 1], bz = out[d + 2] - out[u + 2];
        const nX = ay * bz - az * by, nY = az * bx - ax * bz, nZ = ax * by - ay * bx;
        const m = Math.hypot(nX, nY, nZ) || 1;
        const o = (j * fx + i) * 8;
        out[o + 3] = nX / m; out[o + 4] = nY / m; out[o + 5] = nZ / m;
      }
  }

  /** 重なったとき手前が上に来るよう、奥のますから順に並べる */
  order(mesh: Float32Array, out: Uint16Array): number {
    const [fx, fy] = this.fineSize;
    const cells: { z: number; i: number; j: number }[] = [];
    const F = Sheet.FINE;
    for (let j = 0; j < fy - 1; j += F)
      for (let i = 0; i < fx - 1; i += F) {
        const m = (Math.min(fy - 1, j + 1) * fx + Math.min(fx - 1, i + 1)) * 8;
        cells.push({ z: mesh[m + 2], i, j });
      }
    if (!this.asleep) cells.sort((a, b) => a.z - b.z);
    let k = 0;
    for (const c of cells)
      for (let j = c.j; j < c.j + F; j++)
        for (let i = c.i; i < c.i + F; i++) {
          const a = j * fx + i;
          out[k++] = a; out[k++] = a + 1; out[k++] = a + fx;
          out[k++] = a + 1; out[k++] = a + fx + 1; out[k++] = a + fx;
        }
    return k;
  }
}
