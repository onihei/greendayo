import { handSeed } from "@/lib/board/hand";
import { Timestamp, type DocumentData, type QueryDocumentSnapshot } from "firebase/firestore";

export const CHALKS = ["white", "yellow", "pink", "blue", "green"] as const;
export type ChalkColor = (typeof CHALKS)[number];
export const MAGNETS = ["red", "blue", "yellow", "green", "white"] as const;
export type MagnetColor = (typeof MAGNETS)[number];

type Common = {
  id: string;
  /** 左上の位置 (板の px) */
  left: number;
  top: number;
  width: number;
  createdAt: Date;
  createdBy: string;
  signature: string;
  /** 書いた人の筆跡の種 */
  hand: number;
};

/** チョークで書いた字 */
export type TextArticle = Common & {
  kind: "text"; content: string; color: ChalkColor; size: number; wipes: string[];
  /** 旧サイトの字。形がちがうので、書き直せない */
  old?: true;
};
/** チョークの手描き */
export type DrawArticle = Common & { kind: "draw"; strokes: string; height: number; wipes: string[] };
/** マグネットで留めた写真。ratio は写真の 縦 / 横 */
export type PhotoArticle = Common & { kind: "photo"; src: string; ratio: number; angle: number; magnet: MagnetColor };

export type Article = TextArticle | DrawArticle | PhotoArticle;
type Distribute<T> = T extends unknown ? Omit<T, "createdAt"> : never;
export type ArticleInput = Distribute<Article>;

/** 貼れるのは、このサイトに置いた写真だけ。よその URL は読みにいかない (古い写真はフル URL で入っている) */
export function ownPhoto(src: unknown): string | null {
  if (typeof src !== "string") return null;
  const p = src.replace(/^https?:\/\/(www\.)?susipero\.com(?=\/)/, "");
  return /^\/storage\/[\w./-]+$/.test(p) && !p.includes("..") ? p : null;
}

/** 旧サイトの写真は、content に <img> の文字列で入っている */
function legacyPhoto(content: string): { src: string; angle: number } | null {
  const m = content.match(/<img src="([^"]+)"(?:[^>]*data-rotation="([^"]+)")?/);
  if (!m) return null;
  const a = Number(m[2]);
  return { src: m[1], angle: Number.isFinite(a) ? a : 0 };
}

/** 数でなければ d。範囲の外なら、いちばん近い値 */
const num = (v: unknown, d: number, lo = -20000, hi = 20000) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** 板に出せない形のものは null */
export function fromArticleDoc(doc: QueryDocumentSnapshot<DocumentData>): Article | null {
  // 頭に ~ の付く ID は、板の声かけに使っている
  if (doc.id.startsWith("~")) return null;
  // 送った直後はサーバの時刻がまだ無いので、手もとの時刻で埋める
  const d = doc.data({ serverTimestamps: "estimate" });
  const content = typeof d.content === "string" ? d.content.slice(0, 2000) : "";
  const base: Common = {
    id: doc.id,
    left: num(d.left, 0),
    top: num(d.top, 0),
    width: num(d.width, 200, 40, 9600),
    createdAt: d.createdAt instanceof Timestamp ? d.createdAt.toDate() : new Date(0),
    createdBy: String(d.createdBy ?? ""),
    signature: String(d.signature ?? "").slice(0, 60),
    hand: num(d.hand, handSeed(String(d.createdBy ?? "")), 0, 0xffffffff),
  };
  if (d.kind === "draw") {
    return { ...base, kind: "draw", strokes: String(d.strokes ?? ""), height: num(d.height, 40, 1, 4800), wipes: strings(d.wipes) };
  }
  // <img> の読みかえは、kind の無い旧サイトのデータだけ。いまの板で字として書いた <img> は、ただの字
  const old = d.kind === undefined ? legacyPhoto(content) : null;
  if (d.kind === "photo" || old) {
    const src = ownPhoto(old ? old.src : d.src);
    if (!src) return null;
    return {
      ...base,
      width: Math.min(400, base.width),
      kind: "photo",
      src,
      ratio: num(d.ratio, 1, 0.4, 2),
      angle: old ? num(old.angle, 0, -0.6, 0.6) : num(d.angle, 0, -0.6, 0.6),
      magnet: oneOf(d.magnet, MAGNETS, "red"),
    };
  }
  return {
    ...base,
    // 旧サイトの字は小さかったので、同じ幅のままだと 1 行が短くなりすぎる
    width: d.kind === "text" ? base.width : Math.max(base.width, 600),
    kind: "text",
    content,
    color: oneOf(d.color, CHALKS, "white"),
    size: num(d.size, 42, 14, 120),
    wipes: strings(d.wipes),
    ...(d.kind === "text" ? {} : { old: true as const }),
  };
}

export function toArticleDoc(a: ArticleInput): DocumentData {
  const { id: _id, ...rest } = a;
  return rest;
}

/** 読み上げや一覧で使う、ひとことの説明 */
export function articleLabel(a: Article): string {
  const who = a.signature || "だれか";
  if (a.kind === "text") return `${who}さんの書きこみ「${a.content}」`;
  return a.kind === "photo" ? `${who}さんが貼った写真` : `${who}さんの描いた絵`;
}
