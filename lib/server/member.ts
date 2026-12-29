import { createPublicKey, verify, type KeyObject } from "node:crypto";

// Firebase の ID トークンを確かめて、会員の ID を返す。firebase-admin は入れず、公開鍵だけで検証する。
// https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library

const KEYS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const PROJECT = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "";
/** 会員とみなすログインのしかた (firestore.rules の member() と同じ) */
const DOORS = ["github.com", "twitter.com"];
const EMULATED = process.env.NODE_ENV !== "production" && !!process.env.NEXT_PUBLIC_FIREBASE_EMULATOR;

let keys = new Map<string, KeyObject>();
let until = 0;
let asked = 0;

async function keyOf(kid: string): Promise<KeyObject | null> {
  const now = Date.now();
  // 知らない鍵の名前を送りつけられても、取り直すのは 1 分に 1 回まで
  if (now > until || (!keys.has(kid) && now - asked > 60_000)) {
    asked = now;
    const r = await fetch(KEYS_URL, { cache: "no-store" });
    if (!r.ok) return keys.get(kid) ?? null;
    const { keys: list } = (await r.json()) as { keys: (JsonWebKey & { kid: string })[] };
    keys = new Map(list.map((k) => [k.kid, createPublicKey({ key: k as never, format: "jwk" })]));
    const age = Number(r.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1] ?? 3600);
    until = now + age * 1000;
  }
  return keys.get(kid) ?? null;
}

type Claims = { aud?: string; iss?: string; sub?: string; exp?: number; iat?: number; firebase?: { sign_in_provider?: string } };

/** 会員からの呼び出しなら、その ID。そうでなければ null */
export async function memberOf(req: Request): Promise<string | null> {
  const token = req.headers.get("authorization")?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]*)$/)?.[1];
  if (!token || !PROJECT) return null;
  const [h, p, s] = token.split(".");
  let head: { alg?: string; kid?: string }, body: Claims;
  try {
    head = JSON.parse(Buffer.from(h, "base64url").toString());
    body = JSON.parse(Buffer.from(p, "base64url").toString());
  } catch {
    return null;
  }
  const now = Date.now() / 1000;
  if (body.aud !== PROJECT || body.iss !== `https://securetoken.google.com/${PROJECT}` || !body.sub) return null;
  if (!body.exp || body.exp < now || !body.iat || body.iat > now + 300) return null;
  if (!DOORS.includes(body.firebase?.sign_in_provider ?? "")) return null;
  // エミュレータのトークンには署名がない。本番ビルドではこの道を通らない
  if (EMULATED && head.alg === "none") return body.sub;
  if (head.alg !== "RS256" || !head.kid) return null;
  const key = await keyOf(head.kid).catch(() => null);
  if (!key || !verify("RSA-SHA256", Buffer.from(`${h}.${p}`), key, Buffer.from(s, "base64url"))) return null;
  return body.sub;
}

type Limit = [who: string, max: number, span: number];
const hits = new Map<string, { at: number[]; until: number }>();

/**
 * span 秒のあいだに max 回までの決まりを、まとめて見る。どれかを使いきっていたら、次に使えるまでの秒。使えるなら 0。
 * 断ったぶんは数えない (数えると、断られ続けている人が、ほかの人のぶんまで止めてしまう)
 */
export function tooMany(...limits: Limit[]): number {
  const now = Date.now();
  const lists = limits.map(([who, , span]) => (hits.get(who)?.at ?? []).filter((t) => now - t < span * 1000));
  const wait = Math.max(...lists.map((l, i) => (l.length < limits[i][1] ? 0 : l[l.length - limits[i][1]] + limits[i][2] * 1000 - now)));
  if (wait > 0) return Math.ceil(wait / 1000);
  limits.forEach(([who, , span], i) => hits.set(who, { at: [...lists[i], now], until: now + span * 1000 }));
  if (hits.size > 2000) for (const [who, h] of hits) if (h.until < now) hits.delete(who);
  return 0;
}
