import type { Sfx } from "./sfx";

// 黒板まわりの音を、その場で計算して鳴らす。録音は使わない。
// 打つ音は「板の響き (いくつかの高さの減衰する波) + 当たった瞬間の雑音」、こする音は「粒の雑音」を、動かす速さで強めたり明るくしたりする。
// 黒板をひっかく音がいやに聞こえるのは 2〜4kHz の鋭い山なので、その帯域に高さのはっきりした音は置かない。

export const SOUND = {
  /** 全体の大きさ */
  master: 0.55,
  /** 教室の響き。混ぜる量と、消えるまでの秒 */
  room: 0.16,
  roomTime: 0.55,
  /** こする音。この速さ (画面の px/s) で最大になる */
  scratchFull: 1500,
  scratch: 0.32,
  rubFull: 1300,
  rub: 0.26,
  slideFull: 900,
  slide: 0.4,
  /** 大きさが追いつくまでの秒。立ち上がりと、止まったとき */
  attack: 0.012,
  release: 0.035,
  /** 続けて鳴る点画は、この秒より詰めない */
  gap: 0.028,
};

/** 手のすいたとき。Safari には印が無いので、少し間をあける */
export const whenIdle = (f: () => void) => (typeof requestIdleCallback === "function" ? requestIdleCallback(f, { timeout: 1500 }) : setTimeout(f, 40));

type Mode = [hz: number, decay: number, amp: number];
const TAU = Math.PI * 2;
const between = (a: number, b: number) => a + Math.random() * (b - a);

/** 打つ音。modes が板の響き、grit が当たった瞬間の雑音 */
function hit(sr: number, dur: number, modes: Mode[], grit: { amp: number; decay: number; dull: number }): Float32Array<ArrayBuffer> {
  const x = new Float32Array(Math.ceil(dur * sr));
  for (const [hz, decay, amp] of modes) {
    const f = hz * between(0.95, 1.05), p = between(0, 0.6);
    for (let i = 0; i < x.length; i++) {
      const t = i / sr;
      x[i] += Math.sin(TAU * f * t + p) * Math.exp(-decay * t) * amp;
    }
  }
  let low = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / sr;
    const env = Math.exp(-grit.decay * t);
    if (env < 1e-4) break;
    low += (Math.random() * 2 - 1 - low) * grit.dull;
    x[i] += low * env * grit.amp;
  }
  const a = Math.ceil(0.0006 * sr);
  for (let i = 0; i < a; i++) x[i] *= i / a;
  return x;
}

/** 粒の雑音。1 粒ずつが短く響く。per = 1 秒あたりの粒の数 */
function grains(sr: number, dur: number, per: number, hz: [number, number], decay: number, floor: number): Float32Array<ArrayBuffer> {
  const x = new Float32Array(Math.ceil(dur * sr));
  const n = Math.round(per * dur);
  for (let k = 0; k < n; k++) {
    const at = Math.floor(Math.random() * x.length);
    // 小さい粒が多く、大きい粒はまれ
    const amp = Math.pow(Math.random(), 3) * (Math.random() < 0.5 ? -1 : 1);
    const f = between(hz[0], hz[1]), len = Math.min(Math.ceil((5 / decay) * sr), x.length);
    for (let i = 0; i < len; i++) x[(at + i) % x.length] += Math.sin((TAU * f * i) / sr) * Math.exp((-decay * i) / sr) * amp;
  }
  let peak = 0;
  for (let i = 0; i < x.length; i++) {
    x[i] += (Math.random() * 2 - 1) * floor;
    peak = Math.max(peak, Math.abs(x[i]));
  }
  for (let i = 0; i < x.length; i++) x[i] /= peak;
  return x;
}

type LoopName = "scratch" | "rub" | "slide";
type Loop = { src: AudioBufferSourceNode; tone: BiquadFilterNode; gain: GainNode };
type Name = "tap" | "pen" | "magnet" | "flap" | "crackle" | "thunk";
/** 作っておく波形の細かさ (Hz)。鳴らす装置と違っていても、ブラウザが合わせてくれる */
const RATE = 48000;
/** ごく短い無音 */
const HUSH = "data:audio/wav;base64,UklGRiwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQgAAACAgICAgICAgA==";

export class Synth implements Sfx {
  on = true;
  private ctx: BaseAudioContext | null = null;
  private bus: GainNode | null = null;
  private shots = new Map<Name, AudioBuffer[]>();
  /** 鳴らしつづける音の波形と、装置につないだもの */
  private waves = new Map<LoopName, { wave: AudioBuffer; type: BiquadFilterType; q: number }>();
  private loops = new Map<LoopName, Loop>();
  private last = new Map<Name, number>();
  private strain = 0;
  /** まだ作っていない波形 */
  private rest: (() => void)[] | null = null;

  /**
   * 触られる前の、手のすいたときに、波形を少しずつ作っておく。触ったときに作ると、1/4 秒ほど画面が止まる。
   * 鳴らす装置は、触られてから作る。先に作ると、ブラウザに止められる
   */
  prepare(): void {
    if (!this.on || this.rest || typeof AudioContext === "undefined") return;
    // 聞いている音楽を止めない。消音スイッチにも従う (iOS)
    const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (s) s.type = "ambient";
    // 装置をはじめて起こすときに、画面が 0.2 秒ほど止まる。無音を読ませておくと裏で起きて、触ったときは 3ms で済む
    new Audio(HUSH).load();
    const rest = (this.rest = this.parts());
    const next = () => {
      rest.shift()?.();
      if (this.ctx) this.plug(this.ctx);
      if (rest.length) whenIdle(next);
    };
    whenIdle(next);
  }

  /** 指やキーが触れたときに呼ぶ。ブラウザは、そのときにしか音を出させてくれない */
  unlock(): void {
    this.prepare();
    if (!this.on || typeof AudioContext === "undefined") return;
    // 指が触れただけでは、まだ許されない。離したときに、もう一度呼ばれる
    if (!this.ctx && navigator.userActivation && !navigator.userActivation.isActive) return;
    if (!this.ctx) this.wire(new AudioContext({ latencyHint: "interactive" }));
    const c = this.ctx as AudioContext | null;
    if (c && c.state !== "running") void c.resume().catch(() => {});
  }

  get ready(): boolean {
    return this.on && this.ctx?.state === "running";
  }

  /** 音の通り道を作り、できている波形をつなぐ */
  private wire(c: BaseAudioContext): void {
    this.ctx = c;
    const bus = c.createGain();
    bus.gain.value = SOUND.master;
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -14;
    lim.ratio.value = 6;
    lim.attack.value = 0.002;
    lim.release.value = 0.12;
    bus.connect(lim);
    lim.connect(c.destination);
    this.bus = bus;
    this.plug(c);
    whenIdle(() => this.echo(c, bus, lim));
  }

  /** 教室の響き。この波形だけは、装置と同じ細かさでないと断られる */
  private echo(c: BaseAudioContext, bus: AudioNode, lim: AudioNode): void {
    const ir = c.createBuffer(2, Math.ceil(SOUND.roomTime * c.sampleRate), c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / c.sampleRate;
        low += (Math.random() * 2 - 1 - low) * (0.5 - 0.35 * (t / SOUND.roomTime));
        d[i] = t < 0.009 ? 0 : low * Math.exp(-6.9 * (t / SOUND.roomTime));
      }
    }
    const room = c.createConvolver(), wet = c.createGain();
    room.buffer = ir;
    wet.gain.value = SOUND.room;
    bus.connect(room).connect(wet).connect(lim);
  }

  /** 鳴らしつづける音のうち、まだつないでいないものを、音を絞ったまま動かしはじめる */
  private plug(c: BaseAudioContext): void {
    for (const [name, w] of this.waves) {
      if (this.loops.has(name)) continue;
      const src = c.createBufferSource(), tone = c.createBiquadFilter(), gain = c.createGain();
      src.buffer = w.wave;
      src.loop = true;
      tone.type = w.type;
      tone.Q.value = w.q;
      gain.gain.value = 0;
      src.connect(tone).connect(gain).connect(this.bus!);
      src.start(0, Math.random() * 1.5);
      this.loops.set(name, { src, tone, gain });
    }
  }

  /** 作る波形を 1 つずつに分けたもの。よく鳴る音から */
  private parts(): (() => void)[] {
    const sr = RATE, out: (() => void)[] = [];
    const bake = (x: Float32Array<ArrayBuffer>) => {
      const b = new AudioBuffer({ length: x.length, sampleRate: sr });
      b.copyToChannel(x, 0);
      return b;
    };
    const put = (name: Name, n: number, make: () => Float32Array<ArrayBuffer>) => {
      const list: AudioBuffer[] = [];
      this.shots.set(name, list);
      for (let i = 0; i < n; i++) out.push(() => list.push(bake(make())));
    };
    // チョークの頭が板に当たる「コッ」
    put("tap", 7, () => hit(sr, 0.09, [[240, 78, 0.24], [430, 96, 0.3], [720, 120, 0.34], [1240, 165, 0.34], [1830, 240, 0.2], [5200, 620, 0.09]], { amp: 0.85, decay: 460, dull: 0.7 }));
    // ペン先が紙をこする短い音
    put("pen", 7, () => {
      const x = grains(sr, between(0.05, 0.09), 5200, [1500, 5200], 2600, 0.12);
      for (let i = 0; i < x.length; i++) x[i] *= Math.sin((Math.PI * i) / x.length) ** 0.8;
      return x;
    });
    // 磁石が鉄の板に吸いつく「カチッ」。小さく 2 回はねる
    put("magnet", 3, () => {
      const x = new Float32Array(Math.ceil(0.26 * sr));
      for (const [at, v] of [[0, 1], [between(0.021, 0.029), 0.42], [between(0.038, 0.046), 0.18]]) {
        const h = hit(sr, 0.2, [[165, 34, 0.34], [395, 46, 0.34], [905, 64, 0.38], [1540, 92, 0.34], [4700, 180, 0.14], [6900, 250, 0.08]], { amp: 0.6, decay: 900, dull: 0.8 });
        const o = Math.floor(at * sr);
        for (let i = 0; i < h.length && i + o < x.length; i++) x[i + o] += h[i] * v;
      }
      return x;
    });
    // 紙が磁石の下から抜けて、ひるがえる
    put("flap", 3, () => {
      const n = Math.ceil(0.5 * sr), x = new Float32Array(n);
      const g = grains(sr, 0.5, 1500, [900, 5200], 1500, 0.05);
      let a = 0, b = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const f = 420 + 1500 * Math.exp(-((t - 0.1) ** 2) / 0.008);
        const k = 1 - Math.exp((-TAU * f) / sr);
        a += (Math.random() * 2 - 1 - a) * k;
        b += (a - b) * 0.02;
        const swell = Math.exp(-((t - 0.09) ** 2) / 0.0042) + 0.45 * Math.exp(-((t - 0.24) ** 2) / 0.005) + 0.2 * Math.exp(-((t - 0.38) ** 2) / 0.004);
        x[i] = (a - b) * swell * 1.5 + g[i] * Math.exp(-t * 16) * 0.55;
      }
      return x;
    });
    put("crackle", 8, () => {
      const x = grains(sr, between(0.018, 0.05), 900, [1300, 5600], 1700, 0.02);
      for (let i = 0; i < x.length; i++) x[i] *= (1 - i / x.length) ** 1.5;
      return x;
    });
    // 木の枠が止まる
    put("thunk", 3, () => hit(sr, 0.4, [[82, 15, 0.8], [139, 22, 0.55], [214, 32, 0.4], [352, 50, 0.25], [610, 90, 0.14]], { amp: 0.5, decay: 160, dull: 0.12 }));

    const loop = (name: LoopName, make: () => Float32Array<ArrayBuffer>, type: BiquadFilterType, q: number) =>
      out.push(() => this.waves.set(name, { wave: bake(make()), type, q }));
    loop("scratch", () => grains(sr, 2.3, 4200, [1100, 6200], 2400, 0.09), "bandpass", 0.45);
    loop("rub", () => grains(sr, 2.7, 2600, [240, 1500], 900, 0.05), "lowpass", 0.3);
    loop("slide", () => grains(sr, 3.1, 260, [70, 340], 120, 0.02), "lowpass", 0.5);
    return out;
  }

  /** 試験用に、つなぎ先を差し替えて、いちどに作る */
  build(c: BaseAudioContext): void {
    for (const f of this.parts()) f();
    this.wire(c);
  }

  private shot(name: Name, v: number, rate = 1, at?: number): void {
    const c = this.ctx, list = this.shots.get(name);
    if (!this.ready || !c || !this.bus || !list?.length) return;
    const t = at ?? c.currentTime;
    if (t - (this.last.get(name) ?? -1) < SOUND.gap) return;
    this.last.set(name, t);
    const s = c.createBufferSource();
    s.buffer = list[Math.floor(Math.random() * list.length)];
    s.playbackRate.value = rate * between(0.94, 1.07);
    const g = c.createGain();
    g.gain.value = v * between(0.85, 1.1);
    s.connect(g).connect(this.bus);
    s.start(t);
  }

  private move(name: LoopName, speed: number, full: number, top: number, hz: [number, number], rate: [number, number]): void {
    const c = this.ctx, l = this.loops.get(name);
    if (!c || !l) return;
    const v = this.ready ? Math.min(1, speed / full) : 0;
    const t = c.currentTime;
    l.gain.gain.setTargetAtTime(v < 0.01 ? 0 : top * v ** 0.65, t, v > 0.01 ? SOUND.attack : SOUND.release);
    l.tone.frequency.setTargetAtTime(hz[0] + (hz[1] - hz[0]) * v, t, 0.03);
    l.src.playbackRate.setTargetAtTime(rate[0] + (rate[1] - rate[0]) * v, t, 0.03);
  }

  tap(v: number): void {
    this.shot("tap", 0.5 * v);
  }
  pen(v = 1): void {
    this.shot("pen", 0.09 * v);
  }
  scratch(speed: number, on: boolean): void {
    this.move("scratch", on ? speed : 0, SOUND.scratchFull, SOUND.scratch, [1500, 4300], [0.75, 1.25]);
  }
  rub(speed: number, on: boolean): void {
    this.move("rub", on ? speed : 0, SOUND.rubFull, SOUND.rub, [420, 1500], [0.7, 1.2]);
  }
  slide(speed: number): void {
    this.move("slide", speed, SOUND.slideFull, SOUND.slide, [180, 620], [0.6, 1.5]);
  }
  magnet(): void {
    this.shot("magnet", 0.62);
  }
  paper(strain: number): void {
    const d = Math.abs(strain - this.strain);
    this.strain = strain;
    // 張りが変わったぶんだけ、ぱりっと鳴る
    if (Math.random() < d * 9) this.shot("crackle", Math.min(0.5, 0.08 + d * 3));
  }
  flap(): void {
    this.strain = 0;
    this.shot("flap", 0.6);
  }
  thunk(): void {
    this.shot("thunk", 0.5);
  }
}
