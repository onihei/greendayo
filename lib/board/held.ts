import type { Article, ArticleInput } from "@/types/article";
import { boardBounds, sideIndex, widen, type Board, type Side } from "@/types/board";

/**
 * まだみんなの黒板に届いていない、手もとの変更。みんなの黒板に重ねて見せる。
 * 会員でない人の試し書きや、会員が広げてから送るまでの数秒が、ここに入る。端末に覚えておく。
 */
export type Held =
  /** 書いたもの。sent は、送ったが返事がまだのもの */
  | { k: "post"; a: ArticleInput; at: number; sent?: boolean }
  /** 消したもの。gone なら丸ごと、でなければ wipes の所だけ */
  | { k: "wipe"; id: string; wipes: string[]; gone: boolean }
  /** 広げた板。failed は、送ったが断られたか、つながらなかったもの */
  | { k: "extend"; side: Side; to: number; sent?: boolean; failed?: boolean };

const KEY = "susipero:held";
const MAX = 60;

/** どの書きこみについての変更か */
export const idOf = (h: Held): string | null => (h.k === "post" ? h.a.id : h.k === "wipe" ? h.id : null);

export function overArticles(list: Article[], held: Held[]): Article[] {
  if (!held.length) return list;
  const out = new Map(list.map((a) => [a.id, a]));
  for (const h of held) {
    if (h.k === "post") {
      if (!out.has(h.a.id)) out.set(h.a.id, { ...h.a, createdAt: new Date(h.at) });
    } else if (h.k === "wipe") {
      const a = out.get(h.id);
      if (!a) continue;
      if (h.gone) out.delete(h.id);
      else if (a.kind !== "photo") out.set(h.id, { ...a, wipes: [...a.wipes, ...h.wipes] });
    }
  }
  return [...out.values()];
}

export function overBoard(b: Board, held: Held[]): Board {
  return held.reduce((n, h) => (h.k === "extend" ? widen(n, h.side, h.to, "") : n), b);
}

/** みんなの黒板に届いた変更と、相手がもう無くなった変更を外す。arrived は、サーバに届いている書きこみの id */
export function settled(held: Held[], list: Article[] | null, arrived: Set<string>, board: Board | null): Held[] {
  const ids = list && new Set(list.map((a) => a.id));
  const edge = board && boardBounds(board);
  const mine = new Set(held.flatMap((h) => (h.k === "post" ? [h.a.id] : [])));
  const out = held.filter((h) => {
    if (h.k === "extend") return !edge || (sideIndex(h.side) < 2 ? h.to < edge[sideIndex(h.side)] : h.to > edge[sideIndex(h.side)]);
    if (!ids) return true;
    return h.k === "post" ? !arrived.has(h.a.id) : ids.has(h.id) || mine.has(h.id);
  });
  return out.length === held.length ? held : out;
}

/** 同じ書きこみをこすった跡は、1 つにまとめる */
export function addWipe(held: Held[], id: string, wipes: string[], gone: boolean): Held[] {
  const old = held.find((h): h is Extract<Held, { k: "wipe" }> => h.k === "wipe" && h.id === id);
  if (!old) return [...held, { k: "wipe", id, wipes, gone }];
  return held.map((h) => (h === old ? { ...old, wipes: [...old.wipes, ...wipes], gone: old.gone || gone } : h));
}

const good = (h: Held): boolean =>
  !!h && (h.k === "post" ? typeof h.a?.id === "string" && typeof h.at === "number" && (h.a.kind === "photo" ? !!h.a.src : Array.isArray(h.a.wipes))
    : h.k === "wipe" ? typeof h.id === "string" && Array.isArray(h.wipes)
      : h.k === "extend" && typeof h.to === "number" && ["left", "right", "top", "bottom"].includes(h.side));

export function loadHeld(): Held[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    // 送った返事を聞く前に閉じたものは、まだ送れていないものとして扱う (届いていれば、一覧が来たときに外れる)
    return Array.isArray(v) ? (v as Held[]).filter(good).slice(-MAX).map((h) => (h.k === "wipe" ? h : h.k === "post" ? { ...h, sent: false } : { ...h, sent: false, failed: true })) : [];
  } catch {
    return [];
  }
}

export function saveHeld(held: Held[]): void {
  try {
    if (held.length) localStorage.setItem(KEY, JSON.stringify(held.slice(-MAX)));
    else localStorage.removeItem(KEY);
  } catch {
    // 端末がいっぱいで覚えられなくても、開いているあいだは見えている
  }
}
