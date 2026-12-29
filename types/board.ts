import type { DocumentData } from "firebase/firestore";
import { BOARD } from "@/lib/board/tuning";

export type Side = "left" | "right" | "top" | "bottom";
export const SIDES: readonly Side[] = ["left", "top", "right", "bottom"];
export type Rect4 = [number, number, number, number];

/** 誰かが広げた 1 回ぶん */
export type BoardAdd = { side: Side; to: number; by: string };
/** 書きこみが消された所に残る、チョークのくもり。c = 粉の色の番号、p = 黒板消しの通った道 (無ければ、種 s から決める) */
export type Smear = { x: number; y: number; w: number; h: number; s: number; t: number; c: number; p: string };
/** 道の文字列の長さの上限 (firestore.rules も同じ) */
export const SMEAR_PATH = 1600;

/** みんなで使う 1 枚の板。boards/main に 1 つだけある */
export type Board = {
  base: Rect4;
  adds: BoardAdd[];
  smears: Smear[];
};

export const FIRST_BOARD: Board = { base: [BOARD.left, BOARD.top, BOARD.right, BOARD.bottom], adds: [], smears: [] };

const INDEX: Record<Side, 0 | 1 | 2 | 3> = { left: 0, top: 1, right: 2, bottom: 3 };
export const sideIndex = (s: Side) => INDEX[s];

export function boardBounds(b: Board): Rect4 {
  const r: Rect4 = [...b.base];
  for (const a of b.adds) r[INDEX[a.side]] = a.to;
  return r;
}

/** 1 つの辺を to まで広げた板。もう先まで広がっていれば、そのまま返す */
export function widen(b: Board, side: Side, to: number, by: string): Board {
  const i = INDEX[side], now = boardBounds(b)[i];
  return (i < 2 ? to < now : to > now) ? { ...b, adds: [...b.adds, { side, to, by }] } : b;
}

/** 板 1 枚ずつの四角。先頭がはじめの板、あとは継ぎ足した順 */
export function boardPanels(b: Board): { rect: Rect4; side: Side | null }[] {
  const out: { rect: Rect4; side: Side | null }[] = [{ rect: [...b.base], side: null }];
  const r: Rect4 = [...b.base];
  for (const a of b.adds) {
    const i = INDEX[a.side];
    const p: Rect4 = [...r];
    p[(i + 2) % 4] = r[i];
    p[i] = a.to;
    r[i] = a.to;
    out.push({ rect: p, side: a.side });
  }
  return out;
}

/** 板の端として、ありうる値か。はじめの板より内側や、広げられる限りの外は、ありえない */
function reach(i: number, v: unknown): v is number {
  if (typeof v !== "number" || !Number.isFinite(v)) return false;
  const first = FIRST_BOARD.base[i], far = i % 2 === 0 ? BOARD.maxWidth : BOARD.maxHeight;
  return i < 2 ? v <= first && v >= -far : v >= first && v <= far;
}

/** 読みこむときに、ありえない値を捨てる。1 件の悪い記録で、みんなの板が見えなくならないように */
export function fromBoardDoc(d: DocumentData | undefined): Board {
  if (!d) return FIRST_BOARD;
  const n = (v: unknown, x: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : x);
  const base = FIRST_BOARD.base.map((v, i) => (Array.isArray(d.base) && reach(i, d.base[i]) ? d.base[i] : v)) as Rect4;
  const now: Rect4 = [...base];
  const adds: BoardAdd[] = [];
  const add = (side: Side, to: unknown, by: string) => {
    const i = INDEX[side];
    if (!reach(i, to) || (i < 2 ? to >= now[i] : to <= now[i])) return;
    now[i] = to;
    adds.push({ side, to, by });
  };
  for (const a of (Array.isArray(d.adds) ? d.adds : []).slice(-24)) if (a && SIDES.includes(a.side)) add(a.side, a.to, String(a.by ?? ""));
  // 広さの数のほうが先まで行っていたら、それに合わせる。食い違ったままだと、もうだれも広げられない
  for (const side of SIDES) add(side, d[side], "");
  const at = Date.now();
  const smears = (Array.isArray(d.smears) ? d.smears : []).slice(-24)
    .filter((s) => s && Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.w))
    .map((s) => ({ x: n(s.x, 0, -9600, 9600), y: n(s.y, 0, -4800, 4800), w: n(s.w, 1, 1, 3000), h: n(s.h, 40, 1, 3000), s: n(s.s, 0, 0, 1), t: n(s.t, 0, 0, at), c: Math.round(n(s.c, 0, 0, 4)), p: typeof s.p === "string" && s.p.length <= SMEAR_PATH ? s.p : "" }));
  return { base, adds, smears };
}
