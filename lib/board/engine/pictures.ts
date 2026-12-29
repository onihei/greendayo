import { AGAIN, missing, rest } from "@/lib/again";

/** 写真の絵を持つ大きさ (長い辺の px)。画面で要るぶんだけの大きさで持つ */
export const LEVELS = [192, 448, 896] as const;
/** 同時に開く枚数 */
const AT_ONCE = 4;

let busy = 0;
const line: (() => void)[] = [];
const enter = () => new Promise<void>((ok) => (busy < AT_ONCE ? (busy++, ok()) : line.push(ok)));
const leave = () => {
  const next = line.shift();
  if (next) next();
  else busy--;
};

export const levelFor = (px: number): number => LEVELS.find((l) => l >= px * 0.8) ?? LEVELS[LEVELS.length - 1];

export function fit(src: HTMLImageElement | HTMLCanvasElement, side: number): HTMLCanvasElement {
  const [w, h] = src instanceof HTMLImageElement ? [src.naturalWidth, src.naturalHeight] : [src.width, src.height];
  const k = Math.min(1, side / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

async function open(src: string): Promise<HTMLImageElement> {
  const im = new Image();
  im.decoding = "async";
  im.src = src;
  await im.decode();
  return im;
}

/** 写真を開いて、長い辺が side に収まる大きさにする。もう無い写真なら、すぐにあきらめる */
export async function picture(src: string, side: number): Promise<HTMLCanvasElement> {
  for (let n = 0; ; n++) {
    await enter();
    try {
      return fit(await open(src), side);
    } catch (e) {
      if (n >= AGAIN.length || (await missing(src))) throw e;
    } finally {
      leave();
    }
    await rest(n);
  }
}
