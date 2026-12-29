"use client";

import { auth } from "@/lib/firebase";
import type { AnswerKey } from "./questions";
import type { Tone } from "./tones";

export type Intro = { short: string; text: string };

/** 1 行目が黒板のひとこと、空行のあとが紹介文 */
export function split(raw: string): Intro {
  const t = raw.replace(/\r/g, "").trimStart();
  const i = t.indexOf("\n");
  if (i < 0) return { short: "", text: "" };
  return { short: t.slice(0, i).trim(), text: t.slice(i).replace(/\s*\n\s*/g, "").trim() };
}

export class WriteError extends Error {}

const soon = (s: number) => (s > 0 ? (s < 5400 ? `あと${Math.ceil(s / 60)}分で、` : `あと${Math.round(s / 3600)}時間ほどで、`) : "しばらくすると、");

/** 紹介文を書いてもらう。届いたところまでを onText に渡す */
export async function writeIntro(
  answers: Partial<Record<AnswerKey, string | null>>,
  tone: Tone,
  before: string,
  onText: (now: Intro) => void,
  signal: AbortSignal,
): Promise<Intro> {
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  let raw = "";
  try {
    const res = await fetch("/api/profile-text", {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ answers, tone, before }),
      signal,
    });
    if (res.status === 429) throw new WriteError(`続けてたくさん頼まれたので、ひと休みしています。${soon(Number(res.headers.get("retry-after")))}また頼めます。${token ? "" : "ログインすると、もっと頼めます。"}`);
    if (!res.ok || !res.body) throw new WriteError("うまくつながりませんでした。もう一度ためしてください。");
    const r = res.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      raw += value;
      onText(split(raw));
    }
  } catch (e) {
    if (signal.aborted || e instanceof WriteError) throw e;
    throw new WriteError(navigator.onLine ? "書いている途中で止まってしまいました。もう一度ためしてください。" : "電波がないので、紹介文を頼めませんでした。つながってから、もう一度ためしてください。");
  }
  const out = split(raw);
  if (!out.text) throw new WriteError("うまく書けませんでした。もう一度ためしてください。");
  return out;
}
