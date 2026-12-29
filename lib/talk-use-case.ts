"use client";

import { doc, serverTimestamp, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { sessionRef, sessionsCol } from "@/lib/firestore/sessions";
import { talksCol } from "@/lib/firestore/talks";
import { letterDone, sendLetter } from "@/lib/letter-box";
import { track } from "@/lib/pending";
import { LAST_MAX } from "@/types/session";

const lastOf = (text: string, sender: string) => ({ text: [...text.replace(/\s+/g, " ")].slice(0, LAST_MAX).join(""), sender });

/**
 * 手紙を 1 通出す。ノートの「最後の一通」も、いっしょに書き替える。
 * sessionId が無ければ、はじめての相手なので、ノートを 1 冊おろす。
 * 返すものは、サーバに届いたら終わる。電波が無ければ、つながるまで終わらない。
 */
export function sendTalk({ sessionId, me, to, text }: { sessionId: string | null; me: string; to: string; text: string }): Promise<void> {
  const note = sessionId ? sessionRef(sessionId) : doc(sessionsCol());
  const talk = doc(talksCol(note.id));
  // 届くまでは、端末にも置いておく
  sendLetter(me, to, { id: talk.id, text, ...(sessionId ? {} : { session: note.id }) });
  const b = writeBatch(db);
  if (sessionId) b.update(note, { updatedAt: serverTimestamp(), last: lastOf(text, me), [`seen.${me}`]: serverTimestamp() });
  else b.set(note, { members: [me, to], updatedAt: serverTimestamp(), last: lastOf(text, me), seen: { [me]: serverTimestamp() } });
  b.set(talk, { content: text, sender: me, createdAt: serverTimestamp() });
  return track(b.commit()).finally(() => letterDone(me, to, talk.id));
}
