import { Timestamp, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";

export type Talk = {
  id: string;
  content: string;
  sender: string;
  createdAt: Date;
  /** まだサーバに届いていない */
  pending: boolean;
};

/** 1 通の長さ (firestore.rules では 2000 まで) */
export const TALK_MAX = 400;

export function fromTalkDoc(doc: QueryDocumentSnapshot<DocumentData>): Talk {
  const d = doc.data({ serverTimestamps: "estimate" });
  return {
    id: doc.id,
    content: String(d.content ?? ""),
    sender: String(d.sender ?? ""),
    createdAt: d.createdAt instanceof Timestamp ? d.createdAt.toDate() : new Date(0),
    pending: doc.metadata.hasPendingWrites,
  };
}
