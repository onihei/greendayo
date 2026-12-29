import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { track } from "@/lib/pending";
import { fromArticleDoc, toArticleDoc, type Article, type ArticleInput } from "@/types/article";

const articlesCol = () => collection(db, "articles");
const ref = (id: string) => doc(articlesCol(), id);
/** 一度に見せる書きこみの数。新しいほうから */
const SHOWN = 300;

export function newArticleId(): string {
  return doc(articlesCol()).id;
}

const shown = (a: Article | null): a is Article => a !== null;

/**
 * 黒板の書きこみを見張る。消した印 (goneAt) が付いたものは gone に分ける。
 * 印が付いたまま残っているのは、だれかが消したばかりか、消した人が片付ける前に閉じたもの。
 * arrived は、サーバに届いているものの id。自分がいま書いたものは、届く前から一覧に載る。
 * つながらないと、はじめに「手もとの写しは空」と知らせが来る。何も無い板と見分けがつかないので、サーバの答えを待つ。
 */
export function observeArticles(
  onChange: (articles: Article[], gone: Article[], arrived: Set<string>) => void,
  onError?: (e: unknown) => void,
): Unsubscribe {
  const q = query(articlesCol(), orderBy("createdAt"), limitToLast(SHOWN));
  let known = false;
  return onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
    if (!known && snap.metadata.fromCache) return;
    known = true;
    const [gone, list] = [true, false].map((g) => snap.docs.filter((d) => !!d.get("goneAt", { serverTimestamps: "estimate" }) === g).map(fromArticleDoc).filter(shown));
    onChange(list, gone, new Set(snap.docs.flatMap((d) => (d.metadata.hasPendingWrites ? [] : [d.id]))));
  }, (err) => onError?.(err));
}

/** ひとりの人が書いたもの。新しい順 */
export function observeArticlesBy(userId: string, onChange: (articles: Article[]) => void): Unsubscribe {
  return onSnapshot(query(articlesCol(), where("createdBy", "==", userId)), (snap) => {
    const list = snap.docs.filter((d) => !d.get("goneAt")).map(fromArticleDoc).filter(shown);
    onChange(list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()));
  }, (e) => console.error(e));
}

export async function createArticle(input: ArticleInput): Promise<void> {
  await track(setDoc(ref(input.id), { ...toArticleDoc(input), createdAt: serverTimestamp() }));
}

/** 自分の書いた字を書き直す。消された跡は無くなる */
export async function rewriteArticle(a: Extract<ArticleInput, { kind: "text" }>): Promise<void> {
  const { content, color, size, left, top, width } = a;
  await track(updateDoc(ref(a.id), { content, color, size, left, top, width, wipes: [] }));
}

/** 黒板消しで部分的に消えたところを足す */
export async function wipeArticle(id: string, wipes: string[]): Promise<void> {
  await track(updateDoc(ref(id), { wipes: arrayUnion(...wipes) }));
}

/** 消した (剥がした) 印を付ける。みんなの黒板からはすぐ見えなくなり、少しのあいだは戻せる */
export async function hideArticle(id: string, wipes: string[] = []): Promise<void> {
  await track(updateDoc(ref(id), { goneAt: serverTimestamp(), ...(wipes.length ? { wipes: arrayUnion(...wipes) } : {}) }));
}

/** 消す前に戻す。wipes には、自分がいま付けた跡だけを渡す (ほかの人が消した所は、消えたままにする) */
export async function restoreArticle(id: string, wipes: string[] = []): Promise<void> {
  await track(updateDoc(ref(id), { goneAt: null, ...(wipes.length ? { wipes: arrayRemove(...wipes) } : {}) }));
}

export async function deleteArticle(id: string): Promise<void> {
  await deleteDoc(ref(id));
}
