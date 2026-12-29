"use client";

import { guestHand } from "@/lib/board/guest";
import type { Profile } from "@/types/profile";
import type { AnswerKey } from "./questions";

// 書きかけのプロフィール。途中で閉じても、ログインする前でも、この端末に残しておく。
// 会員の答えは 1 問ごとに自分のページへ残すので、ここにあるのは、まだ届いていない答えと、まだ決めていない紹介文だけ。
const GUEST = "susipero:profile";
const MINE = "susipero:profile:mine";
const keyOf = (uid: string | null) => (uid ? MINE : GUEST);

export type Written = Partial<Pick<Profile, AnswerKey | "hand" | "text" | "short" | "photoUrl">>;
export type Draft = Written & {
  /** だれが書いたか。ログインしていなければ null。ほかの人の用紙に混ぜない */
  uid: string | null;
  at: number;
  /** ログインしたら残してほしいと言われている */
  keep?: boolean;
  /** text は、まだ「これで決まり」を押していない */
  undecided?: boolean;
};

export function readDraft(uid: string | null): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(keyOf(uid)) ?? "null") as Draft | null;
    return d && (d.uid ?? null) === uid ? { ...d, uid, at: d.at ?? 0 } : null;
  } catch {
    return null;
  }
}

function put(uid: string | null, d: Draft | null): void {
  try {
    if (d) localStorage.setItem(keyOf(uid), JSON.stringify(d));
    else localStorage.removeItem(keyOf(uid));
  } catch {
    // 残せなくても、この画面のあいだは使える
  }
}

/** 書いたところだけを、下書きに重ねる */
export function writeDraft(uid: string | null, patch: Written & Pick<Draft, "keep" | "undecided">): void {
  put(uid, { ...readDraft(uid), ...patch, uid, at: Date.now() });
}

const parts = ({ uid: _u, at: _a, keep: _k, undecided: _d, ...w }: Draft): Written => w;
/** 下書きのうち、書いてあるところだけ */
export const writtenIn = (d: Draft): Written => Object.fromEntries(Object.entries(parts(d)).filter(([, v]) => v !== null && v !== undefined && v !== ""));

/** 届いたぶんを、下書きから外す。そのあいだに書き直していたら残す */
export function settleDraft(uid: string, sent: Written): void {
  const d = readDraft(uid);
  if (!d) return;
  const rest = Object.entries(parts(d)).filter(([k, v]) => !(k in sent) || sent[k as keyof Written] !== v);
  put(uid, rest.length ? { ...Object.fromEntries(rest), uid, at: d.at, undecided: d.undecided } : null);
}

export const dropDraft = (uid: string | null): void => put(uid, null);

/** ログインしていない人の、まっさらなプロフ帳 */
export function guestProfile(): Profile {
  const d = readDraft(null);
  return { photoUrl: null, ...(d && writtenIn(d)), userId: "guest", nickname: d?.nickname ?? "", hand: d?.hand ?? guestHand() };
}
