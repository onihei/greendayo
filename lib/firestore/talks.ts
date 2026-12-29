import { collection, limitToLast, onSnapshot, orderBy, query, type Unsubscribe } from "firebase/firestore";
import { fromTalkDoc, type Talk } from "@/types/talk";
import { sessionRef } from "./sessions";

export const talksCol = (sessionId: string) => collection(sessionRef(sessionId), "talks");

/** ノートの手紙を、古い順に。新しいほうから count 通 */
export function observeTalks(sessionId: string, count: number, onChange: (talks: Talk[]) => void, onError?: (e: unknown) => void): Unsubscribe {
  return onSnapshot(
    query(talksCol(sessionId), orderBy("createdAt"), limitToLast(count)),
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.empty && snap.metadata.fromCache) return;
      onChange(snap.docs.map(fromTalkDoc));
    },
    (err) => onError?.(err),
  );
}
