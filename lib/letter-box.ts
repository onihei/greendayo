"use client";

// 書きかけの手紙と、出したがまだ届いていない手紙。
// 電波が切れたまま閉じても失くさないように、届くまでこの端末に置いておく。
const KEY = "susipero:letters";

/** 出したが、まだ届いていない一通。session は、はじめての手紙といっしょに作るノートの id */
export type Going = { id: string; text: string; session?: string };
type Entry = { text: string; going: Going[] };
type Box = { uid: string; to: Record<string, Entry> };

function open(uid: string): Box {
  try {
    const b = JSON.parse(localStorage.getItem(KEY) ?? "null") as Box | null;
    if (b?.uid === uid && b.to) return b;
  } catch {
    // 読めなければ、空の箱から
  }
  return { uid, to: {} };
}

function change(uid: string, to: string, f: (e: Entry) => Entry): void {
  const b = open(uid), e = f(b.to[to] ?? { text: "", going: [] });
  if (e.text || e.going.length) b.to[to] = e;
  else delete b.to[to];
  try {
    if (Object.keys(b.to).length) localStorage.setItem(KEY, JSON.stringify(b));
    else localStorage.removeItem(KEY);
  } catch {
    // 残せなくても、出すことはできる
  }
}

export const letterTo = (uid: string, to: string): Entry => open(uid).to[to] ?? { text: "", going: [] };
/** 書きかけを残す。back は、届かなかったので書きかけに戻したもの */
export const draftLetter = (uid: string, to: string, text: string, back: string[] = []): void =>
  change(uid, to, (e) => ({ text, going: e.going.filter((g) => !back.includes(g.id)) }));
export const sendLetter = (uid: string, to: string, g: Going): void => change(uid, to, (e) => ({ text: "", going: [...e.going, g] }));
export const letterDone = (uid: string, to: string, id: string): void => change(uid, to, (e) => ({ ...e, going: e.going.filter((g) => g.id !== id) }));

export function dropLetters(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 何もしない
  }
}
