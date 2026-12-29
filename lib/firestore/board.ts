import { doc, onSnapshot, runTransaction, serverTimestamp, type DocumentData, type Unsubscribe } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { BOARD } from "@/lib/board/tuning";
import { FIRST_BOARD, boardBounds, fromBoardDoc, sideIndex, type Board, type BoardAdd, type Rect4, type Side, type Smear } from "@/types/board";

const boardRef = () => doc(db, "boards", "main");
/** 継ぎ足しの記録はこの数まで。古いものは、はじめの板に合わせてしまう */
const MAX_ADDS = 24;
const MAX_SMEARS = 24;

export function observeBoard(onChange: (b: Board) => void, onError?: (e: unknown) => void): Unsubscribe {
  let known = false;
  return onSnapshot(boardRef(), { includeMetadataChanges: true }, (s) => {
    // つながらないあいだの「無い」は、サーバの答えではない
    if (!known && s.metadata.fromCache) return;
    known = true;
    onChange(fromBoardDoc(s.data()));
  }, (e) => onError?.(e));
}

/** まだ文書が無いときの、はじめの板 */
function firstDoc(): DocumentData {
  const [left, top, right, bottom] = boardBounds(FIRST_BOARD);
  return { left, top, right, bottom, base: FIRST_BOARD.base, adds: [], smears: [] };
}

/**
 * 変わる項目だけを、文書にある値から作って書く。
 * 読むときに丸めた値 (fromBoardDoc) を書き戻すと、ほかの項目まで変わったことになり、ルールに断られる。
 */
async function change(by: string, f: (d: DocumentData) => DocumentData | null): Promise<void> {
  await runTransaction(db, async (tx) => {
    const s = await tx.get(boardRef());
    const old = s.data(), patch = f(old ?? firstDoc());
    if (!patch) return;
    const stamp = { updatedAt: serverTimestamp(), updatedBy: by };
    if (old) tx.update(boardRef(), { ...patch, ...stamp });
    else tx.set(boardRef(), { ...firstDoc(), ...patch, ...stamp });
  });
}

export async function extendBoard(side: Side, to: number, by: string): Promise<void> {
  await change(by, (d) => {
    const i = sideIndex(side), now = d[side] as number;
    // ほかの人がもっと先まで広げていたら、何もしない
    if (i >= 2 ? to <= now : to >= now) return null;
    // 送るのを待つあいだに板が変わっていても、広げられる限りはこえない
    const next = { ...d, [side]: to };
    if (next.right - next.left > BOARD.maxWidth || next.bottom - next.top > BOARD.maxHeight) return null;
    let base = d.base as Rect4, adds = [...(d.adds as BoardAdd[]), { side, to, by }];
    while (adds.length > MAX_ADDS) {
      base = boardBounds({ base, adds: adds.slice(0, 1), smears: [] });
      adds = adds.slice(1);
    }
    return { [side]: to, base, adds };
  });
}

export async function addSmear(x: Smear, by: string): Promise<void> {
  await change(by, (d) => ({ smears: [...(d.smears as Smear[]), x].slice(-MAX_SMEARS) }));
}
