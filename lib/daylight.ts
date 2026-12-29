import { canopy, CANOPY, RISE, SET, skyAt, skyOf, type Sky } from "@/lib/board/engine/light";

// 黒板のほかのページに落ちる、窓の光。太陽も窓も木も黒板と同じものを使う。小さな絵に焼いて大きく引きのばすので、
// 影のふちはやわらかい。絵は 2 枚。壁・机・コルクには黒板のまわりの壁と同じ強さの光を、
// 紙の上には、字を読むじゃまをしない弱さの光を当てる。

export const DAYLIGHT = {
  /** 絵の 1 画素が受けもつ幅 (px) */
  cell: 6,
  /** 黒板の 1px (1.5mm) が、ページの何 px にあたるか */
  scale: 1.2,
  /** 紙に、まっすぐ来る光の強さ。黒板の 4 分の 1 で、日かげの紙は日なたの 84% の明るさになる */
  beam: 0.24,
  /** 紙がいちばん白く見える明るさ */
  white: 0.73,
  /** 壁・机・コルクが光をはね返す割合と、地の色がそのまま見える光の量。黒板のまわりの壁を測って合わせた */
  ground: { albedo: 0.7, full: 1.47, air: 1.1, sun: 0.9, lamp: 0.78 },
  /** 窓の桟の影のぼけ (黒板の px) */
  soft: 15,
  /** 葉を減らす量。黒板と同じ茂りだと、紙の上ではしみに見える */
  thin: 0.42,
  /** 紙に回ってくる光の色あい。壁に当たって返る光で、日かげの紙が灰色にしずまない */
  warm: [1.045, 1.0, 0.94],
  /** 光を計算しなおす間 (秒) */
  every: 120,
};

/** 窓は横 1240・縦 1660 でくり返す (黒板の px)。黒板の LIGHT_FS と同じ数 */
const P = 1240, Q = 1660;

const step = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const band = (x: number, a: number, b: number, s: number) => step(a - s, a + s, x) - step(b - s, b + s, x);
const sash = (x: number, s: number) => band(x, 0, 548, s) + band(x, 584, 1132, s);
const lum = (r: number, g: number, b: number) => r * 0.3 + g * 0.59 + b * 0.11;

type Shade = { w: number; h: number; at: Float32Array };
let kept: { key: string; shade: Shade } | null = null;

/** 窓の外の木の影。1 = 光がとおる。縦は Q でくり返す */
function shadeOf(d: Date, sky: Sky, k: number): Shade {
  const key = `${d.getMonth()}/${Math.round(sky.cast[0] * 20)}`;
  if (kept?.key === key) return kept.shade;
  const w = Math.ceil(CANOPY.w / k), h = Math.round(Q / k);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, w, h);
  const { leaves, suns } = canopy(d, DAYLIGHT.thin);
  /** はしにかかるものは、反対がわにも描く */
  const each = (x0: number, y0: number, r: number, f: (x: number, y: number) => void) => {
    const x = x0 % w, y = y0 % h;
    for (const dx of x < r ? [0, w] : x > w - r ? [0, -w] : [0]) for (const dy of y < r ? [0, h] : y > h - r ? [0, -h] : [0]) f(x + dx, y + dy);
  };
  g.beginPath();
  for (let i = 0; i < leaves.length; i += 8) {
    const a = leaves[i + 2], l = leaves[i + 3] / k, b = Math.max(0.4, leaves[i + 4] / k);
    each(leaves[i] / k, leaves[i + 1] / k, l, (x, y) => {
      g.moveTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.ellipse(x, y, l, b, a, 0, Math.PI * 2);
    });
  }
  g.fillStyle = "rgb(0 0 0 / 0.94)";
  g.fill();
  // 葉は窓の遠くにあるので、影はぼける
  const im = g.getImageData(0, 0, w, h), a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += im.data[(((y + j + h) % h) * w + ((x + i + w) % w)) * 4] * (i || j ? 1 : 2);
    a[y * w + x] = s / 10;
  }
  for (let i = 0; i < a.length; i++) im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = a[i];
  g.putImageData(im, 0, 0);
  // 葉のすきまを抜けた光は、太陽の丸い像になる
  const tilt = Math.atan2(sky.cast[1], sky.cast[0]);
  for (let i = 0; i < suns.length; i += 8) {
    const r = suns[i + 3] / k;
    g.fillStyle = `rgb(255 255 255 / ${((0.22 + 0.2 * Math.floor(suns[i + 7] / 10)) * 0.72).toFixed(2)})`;
    each(suns[i] / k, suns[i + 1] / k, r * 1.3, (x, y) => {
      g.beginPath();
      g.ellipse(x, y, r * 1.25, r, tilt, 0, Math.PI * 2);
      g.fill();
    });
  }
  const px = g.getImageData(0, 0, w, h).data, at = new Float32Array(w * h);
  for (let i = 0; i < at.length; i++) at[i] = px[i * 4] / 255;
  const shade = { w, h, at };
  kept = { key, shade };
  return shade;
}

/** 黒板の enc と同じ、光の量から画面の値への曲線 */
const tone = (v: number) => (v > 0.6 ? 1 - 0.4 * Math.exp((0.6 - v) * 2.5) : v) ** (1 / 2.2);
const FULL = tone(DAYLIGHT.ground.albedo * DAYLIGHT.ground.full);

/** 日の当たりぐあい sun と灯り lamp (どちらも 0..1) の所で、紙と、壁や机にかける色 (0..1) */
function tints(sky: Sky, sun: number, lamp: number): [paper: number[], ground: number[]] {
  const { beam, white, warm, ground: g } = DAYLIGHT;
  const paper = [0, 1, 2].map((n) => Math.min(1, (sky.amb[n] * warm[n] + beam * (sky.sun[n] * sun + sky.lamp[n] * lamp)) / white) ** (1 / 2.2));
  // 紙の光は壁や机にも重なるので、そのぶんを引いておく
  const ground = [0, 1, 2].map((n) => Math.min(1, tone(g.albedo * (sky.amb[n] * g.air + sky.sun[n] * sun * g.sun + sky.lamp[n] * lamp * g.lamp)) / FULL / paper[n]));
  return [paper, ground];
}

export type Sunlight = {
  /** 乗算で重ねる絵。紙と、壁・机・コルク */
  paper: HTMLCanvasElement;
  ground: HTMLCanvasElement;
  /** 絵を重ねる幅と、縦にくり返す高さ (px) */
  wide: number;
  tall: number;
  /** ページの (x, y) で、まっすぐ来る光がどれだけ勝っているか。1 = 日なた、0 = 日かげ */
  beamAt(x: number, y: number): number;
};

/** 幅 width px のページに重ねる光 */
export function daylight(d: Date, width: number): Sunlight {
  const { cell, scale, soft } = DAYLIGHT, sky = skyAt(d), k = cell / scale;
  const w = Math.ceil(width / cell), h = Math.round(Q / k);
  const [paper, ground] = [0, 1].map(() => Object.assign(document.createElement("canvas"), { width: w, height: h }));
  const [gp, gg] = [paper, ground].map((c) => c.getContext("2d")!), ip = gp.createImageData(w, h), ig = gg.createImageData(w, h);
  const sunny = lum(...sky.sun) > 0.01, shade = sunny ? shadeOf(d, sky, k) : null;
  const [x0, y0, slope, wide] = sky.win, suns = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const X = (i + 0.5) * k, Y = (j + 0.5) * k;
    let sun = 0;
    if (shade) {
      const qx = (X - x0) / wide, qy = Y - y0 - slope * (X - x0);
      const x = qx - Math.floor(qx / P) * P, y = qy - Math.floor((qy + 325) / Q) * Q;
      const panes = sash(x, soft) + sash(x - P, soft), rows = band(y, 0, 262, soft) + band(y, 306, 1010, soft);
      sun = Math.min(1, panes * rows) * shade.at[(j % shade.h) * shade.w + (Math.floor((X - CANOPY.x) / k) % shade.w)];
    }
    suns[j * w + i] = sun;
    // 天井の灯りは、部屋のまん中ほど明るい
    const [a, b] = tints(sky, sun, 1 - 0.09 * Math.abs((i + 0.5) / w - 0.5) * 2), o = (j * w + i) * 4;
    // 端数はばらつかせて丸める。そろえて丸めると、ゆるい明暗に段が見える
    const r = Math.random() - 0.5;
    for (let n = 0; n < 3; n++) {
      ip.data[o + n] = 255 * a[n] + r;
      ig.data[o + n] = 255 * b[n] + r;
    }
    ip.data[o + 3] = ig.data[o + 3] = 255;
  }
  gp.putImageData(ip, 0, 0);
  gg.putImageData(ig, 0, 0);
  const share = (b: number) => b / (b + lum(...sky.amb)), top = share(1.05);
  const beamAt = (x: number, y: number) => {
    const i = Math.min(w - 1, Math.max(0, Math.floor(x / cell))), j = ((Math.floor(y / cell) % h) + h) % h;
    return Math.min(1, share(lum(...sky.sun) * suns[j * w + i] + lum(...sky.lamp) * 0.6) / top);
  };
  return { paper, ground, wide: w * cell, tall: h * cell, beamAt };
}

/** 部屋の光を受けとる CSS の変数。はじめの 4 つは数、あとは色 */
const NAMES = ["--room", "--warm", "--sx", "--sy", "--flat-paper", "--flat-ground", "--lit-paper", "--out-wall", "--out-desk", "--out-board"];
/** 紙と、ページの外 (スマホの上下の帯) に見せる壁と机の、地の色 */
const PAPER = [255, 253, 246], WALL = [240, 230, 199], DESK = [224, 184, 132];

const clip = (v: number) => Math.min(1, Math.max(0, v));
/**
 * 看板や札にかけている CSS の filter (globals.css) と同じ計算を、紙の色に。
 * iPhone は、下タブの地の色を画面の下の帯にも使うが、filter は見てくれないので、色のほうを先に求めておく
 */
function litPaper(bright: number, w: number): number[] {
  const s = w * (0.54 - 0.24 * w), a = (-6.5 * w * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), t = 1 + 0.69 * w;
  const grey = [0.213, 0.715, 0.072], same = (i: number, j: number) => (i === j ? 1 : 0);
  const sepia = [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]];
  const turn = [[-0.213, -0.715, 0.928], [0.143, 0.14, -0.283], [-0.787, 0.715, 0.072]];
  const steps = [
    (i: number, j: number) => same(i, j) * (1 - s) + sepia[i][j] * s,
    (i: number, j: number) => grey[j] + cos * (same(i, j) - grey[j]) + sin * turn[i][j],
    (i: number, j: number) => grey[j] + t * (same(i, j) - grey[j]),
  ];
  return steps.reduce((c, m) => [0, 1, 2].map((i) => clip(m(i, 0) * c[0] + m(i, 1) * c[1] + m(i, 2) * c[2])), PAPER.map((v) => clip((v / 255) * bright * (1 + 0.16 * w)))).map((v) => v * 255);
}

/** 看板や下タブの明るさ (0..1)、灯りの黄み (0..1)、物の影ののびる向き (2 つ)、それから NAMES の色 (0..255) */
function roomOf(s: Sky): number[] {
  const { beam, white, warm } = DAYLIGHT;
  const [r, g, b] = s.amb.map((a, i) => (a * warm[i] + beam * (s.sun[i] + s.lamp[i])) / white);
  // 昼の光もわずかに黄色いが、帯まで黄ばんで見えるので、日がかたむくまでは白いままにする
  const noon = step(0.8, 1, s.day) * (1 - step(0.17, 0.36, r - b));
  const tint = Math.min(0.6, Math.max(0, 1 - (b / r) ** (1 / 2.2)) / 0.41) * (1 - noon);
  const bright = Math.min(1, lum(r, g, b) ** 0.65) / (1 + 0.2 * tint);
  const flat = tints(s, 0.4, 0.95), dim = tints(s, 0.1, 1);
  const lit = (c: number[], [paper, ground]: number[][]) => c.map((v, n) => v * paper[n] * ground[n]);
  return [bright, tint, s.cast[0], s.cast[1], ...flat.flat().map((v) => v * 255), ...litPaper(bright, tint), ...lit(WALL, flat), ...lit(DESK, flat), ...lit(WALL, dim)]
    .map((v, n) => +v.toFixed(n < 4 ? 3 : 0));
}

/** いまの部屋の光を、CSS の変数の名前と値で */
export function roomAt(d: Date): [name: string, value: string][] {
  const v = roomOf(skyAt(d));
  return NAMES.map((name, i) => [name, i < 4 ? `${v[i]}` : `rgb(${v.slice(i * 3 - 8, i * 3 - 5)})`]);
}

/**
 * 画面が出る前に、部屋の明るさだけ決めておく小さなスクリプト。光の絵ができるまでの一瞬に、夜の教室がまっ白に光らない。
 * 太陽の高さ 0.1 きざみの表を持たせ、訪れた人の時計で、あいだをならして引く。ブラウザの帯の色 (theme-color) もここで付ける。
 * Next の viewport にまかせると、ページを移るたびに昼の色へもどされる
 */
export function firstLight(dev: boolean): string {
  const table = Array.from({ length: 35 }, (_, i) => roomOf(skyOf(i / 10 - 1.2)));
  const now = dev ? 'var q=new URLSearchParams(location.search),h=+q.get("h");if(h){if(q.get("m"))d.setMonth(q.get("m")-1);d.setHours(h|0,h%1*60)}' : "";
  return `(function(){try{var d=new Date();${now}var T=${JSON.stringify(table)},m=d.getMonth()+(d.getDate()-15)/30,i=Math.floor(m),f=m-i,p=function(t){return t[(i+12)%12]*(1-f)+t[(i+13)%12]*f},r=p(${JSON.stringify(RISE)}),s=p(${JSON.stringify(SET)}),o=d.getHours()+d.getMinutes()/60,a=(o-r)/(s-r);if(a<0)a=o-r;if(a>1)a=1+o-s;if(a>2.2||a<-1.2)a=2.2;var k=(a+1.2)*10,n=Math.min(33,Math.floor(k)),v=T[n].map(function(q,j){return q+(T[n+1][j]-q)*(k-n)}),c=document.documentElement.style;${JSON.stringify(NAMES)}.forEach(function(n,i){c.setProperty(n,i<4?v[i]:"rgb("+v.slice(i*3-8,i*3-5)+")")});var u=location.pathname,e=document.createElement("meta");e.name="theme-color";e.content=c.getPropertyValue(u=="/"?"--out-board":/^\\/(games|lab)/.test(u)?"--out-wall":"--out-desk");document.head.append(e)}catch(e){}})()`;
}
