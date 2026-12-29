import type { DocumentData, DocumentSnapshot } from "firebase/firestore";

export type Profile = {
  userId: string;
  nickname: string;
  photoUrl: string | null;
  age?: string | null;
  born?: string | null;
  job?: string | null;
  interesting?: string | null;
  book?: string | null;
  movie?: string | null;
  goal?: string | null;
  treasure?: string | null;
  text?: string | null;
  /** 黒板に書くひとこと */
  short?: string | null;
  /** 筆跡の種。選んでいなければ null (ID から決まる) */
  hand?: number | null;
};

/** 答えたくないと言われた欄に入れておく言葉。null は、まだ聞いていない欄 */
export const SECRET = "ひみつ";

/** 名前の長さ (アンケートの欄と同じ)。答えと文は firestore.rules の上限 */
export const NAME_MAX = 20;
const ANSWER_MAX = 60, TEXT_MAX = 3000, SHORT_MAX = 120;

const cut = (s: string, n: number) => [...s].slice(0, n).join("");
/** 名前として使える形にする。空なら「名無し」 */
export const cleanName = (v: unknown): string => cut(String(v ?? "").replace(/\s+/g, " ").trim(), NAME_MAX).trim() || "名無し";

/** 顔写真として読みにいってよい場所。それ以外は、見た人の端末がよそのサーバへつながってしまう */
const FACES = /^(\/storage\/profile\/|https:\/\/(www\.)?susipero\.com\/storage\/|https:\/\/avatars\.githubusercontent\.com\/|https:\/\/(pbs|abs)\.twimg\.com\/)/;
export const facePhoto = (v: unknown): string | null => (typeof v === "string" && v.length <= 600 && FACES.test(v) ? v : null);

export const ANONYMOUS_PROFILE: Profile = {
  userId: "anonymous",
  nickname: "名無し",
  photoUrl: null,
};

const ANSWERS = ["age", "born", "job", "interesting", "book", "movie", "goal", "treasure"] as const;

export function fromProfileDoc(doc: DocumentSnapshot<DocumentData>): Profile {
  const d = doc.data() ?? {};
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    userId: doc.id,
    nickname: str(d.nickname)?.slice(0, 60) || "名無し",
    photoUrl: facePhoto(d.photoUrl),
    ...Object.fromEntries(ANSWERS.map((k) => [k, str(d[k])])),
    text: str(d.text),
    short: str(d.short),
    hand: Number.isInteger(d.hand) && d.hand >= 0 ? d.hand : null,
  };
}

export function toProfileDoc(p: Profile): DocumentData {
  const upto = (v: string | null | undefined, n: number) => (v ? cut(v, n) : null);
  return {
    nickname: cleanName(p.nickname),
    photoUrl: facePhoto(p.photoUrl),
    ...Object.fromEntries(ANSWERS.map((k) => [k, upto(p[k], ANSWER_MAX)])),
    text: upto(p.text, TEXT_MAX),
    short: upto(p.short, SHORT_MAX),
    hand: p.hand ?? null,
  };
}
