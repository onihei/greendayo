import { FIRST_BOARD, fromBoardDoc, type Board } from "@/types/board";

/** 前に来たときの板の広さと、見せた所。書きこみが届く前から、同じ板を同じ大きさで見せるために覚えておく */
export type Last = { board: Board; at: [number, number] | null };

const KEY = "susipero:last";

export function loadLast(): Last {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const at = Array.isArray(d.at) && d.at.length === 2 && d.at.every(Number.isFinite) ? (d.at as [number, number]) : null;
    return { board: fromBoardDoc(d.board), at };
  } catch {
    return { board: FIRST_BOARD, at: null };
  }
}

export function saveLast(l: Last): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    // 覚えられなくても、次に開くとき、はじめの板から始まるだけ
  }
}
