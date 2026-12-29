import { Timestamp, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";

export type Session = {
  id: string;
  members: string[];
  updatedAt: Date;
  /** いちばん新しい手紙。一覧で、開かずに見せる */
  last: { text: string; sender: string } | null;
  /** それぞれの人が、最後にこのノートを開いた時刻 */
  seen: Record<string, Date>;
  /** 自分の書いたぶんが、まだサーバに届いていない */
  pending: boolean;
};

/** last に入れる文の長さ (firestore.rules でも見ている) */
export const LAST_MAX = 80;

export const otherOf = (s: Session, userId: string): string | null => s.members.find((id) => id !== userId) ?? null;

/** 相手から届いていて、まだ開いていない */
export function unread(s: Session, userId: string): boolean {
  if (!s.last || s.last.sender === userId) return false;
  const at = s.seen[userId];
  return !at || at.getTime() < s.updatedAt.getTime();
}

export function fromSessionDoc(doc: QueryDocumentSnapshot<DocumentData>): Session {
  const d = doc.data({ serverTimestamps: "estimate" });
  const seen: Record<string, Date> = {};
  for (const [k, v] of Object.entries((d.seen ?? {}) as Record<string, unknown>)) if (v instanceof Timestamp) seen[k] = v.toDate();
  return {
    id: doc.id,
    members: (Array.isArray(d.members) ? d.members : []).filter((m): m is string => typeof m === "string"),
    updatedAt: d.updatedAt instanceof Timestamp ? d.updatedAt.toDate() : new Date(0),
    last: d.last && typeof d.last.text === "string" ? { text: d.last.text.slice(0, 200), sender: String(d.last.sender) } : null,
    seen,
    pending: doc.metadata.hasPendingWrites,
  };
}
