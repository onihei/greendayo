import {
  collection, doc, getDocs, limit, onSnapshot, query, serverTimestamp, updateDoc, where, writeBatch, type Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { track } from "@/lib/pending";
import { fromSessionDoc, type Session } from "@/types/session";

export const sessionsCol = () => collection(db, "sessions");
export const sessionRef = (id: string) => doc(sessionsCol(), id);

/** ひとつのノート。消えていたり、自分のものでなければ null。電波が無くて分からないあいだは、何も言わない */
export function observeSession(id: string, onChange: (s: Session | null) => void): Unsubscribe {
  return onSnapshot(sessionRef(id), { includeMetadataChanges: true }, (snap) => {
    if (snap.exists()) onChange(fromSessionDoc(snap));
    else if (!snap.metadata.fromCache) onChange(null);
  }, () => onChange(null));
}

/** 自分のノートを、新しい順に */
export function observeSessions(userId: string, onChange: (sessions: Session[]) => void, onError?: (e: unknown) => void): Unsubscribe {
  return onSnapshot(
    query(sessionsCol(), where("members", "array-contains", userId)),
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.empty && snap.metadata.fromCache) return;
      onChange(snap.docs.map(fromSessionDoc).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()));
    },
    (err) => onError?.(err),
  );
}

/** 開いたことを残す */
export async function seeSession(id: string, userId: string): Promise<void> {
  await updateDoc(sessionRef(id), { [`seen.${userId}`]: serverTimestamp() });
}

/** ノートを、中の手紙ごと捨てる */
export async function deleteSession(id: string): Promise<void> {
  for (;;) {
    const snap = await getDocs(query(collection(sessionRef(id), "talks"), limit(400)));
    if (snap.empty) break;
    const b = writeBatch(db);
    for (const d of snap.docs) b.delete(d.ref);
    await track(b.commit());
  }
  const b = writeBatch(db);
  b.delete(sessionRef(id));
  await track(b.commit());
}
