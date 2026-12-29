// Firestore のルール (firestore.rules) を、エミュレータで確かめる。
//   firebase emulators:start --only firestore --project demo-susipero   (ポート 8085)
//   node scripts/check-rules.mjs [ホスト:ポート]
// 専用の仮プロジェクト demo-rules に読みこませて試すので、ほかのデータには触らない。
import { readFileSync } from "node:fs";

const HOST = `http://${process.argv[2] ?? "127.0.0.1:8085"}`, P = "demo-rules";
const DB = `projects/${P}/databases/(default)`, DOCS = `${HOST}/v1/${DB}/documents`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
/** "a" は GitHub で入った会員。"a@password" のように、入り方を変えられる */
const token = (who) => {
  const [uid, by = "github.com"] = who.split("@");
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: uid, user_id: uid, aud: P, iss: `https://securetoken.google.com/${P}`, iat: now, exp: now + 3600, firebase: { sign_in_provider: by, identities: {} } })}.`;
};
const head = (who) => ({ "Content-Type": "application/json", ...(who ? { Authorization: `Bearer ${who === "owner" ? "owner" : token(who)}` } : {}) });

/** JS の値 → Firestore の値。NOW はサーバの時刻に置きかわる */
const NOW = Symbol("now");
const val = (v) =>
  v === null ? { nullValue: null }
  : typeof v === "string" ? { stringValue: v }
  : typeof v === "boolean" ? { booleanValue: v }
  : typeof v === "number" ? (Number.isNaN(v) ? { doubleValue: "NaN" } : Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : v instanceof Date ? { timestampValue: v.toISOString() }
  : Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
const write = (path, data, { mask = false, exists } = {}) => {
  const plain = Object.entries(data).filter(([, v]) => v !== NOW), now = Object.entries(data).filter(([, v]) => v === NOW);
  return {
    update: { name: `${DB}/documents/${path}`, fields: Object.fromEntries(plain.map(([k, v]) => [k, val(v)])) },
    ...(mask ? { updateMask: { fieldPaths: plain.map(([k]) => k) } } : {}),
    ...(now.length ? { updateTransforms: now.map(([k]) => ({ fieldPath: k, setToServerValue: "REQUEST_TIME" })) } : {}),
    ...(exists === undefined ? {} : { currentDocument: { exists } }),
  };
};
const commit = async (who, writes) => (await fetch(`${DOCS}:commit`, { method: "POST", headers: head(who), body: JSON.stringify({ writes }) })).status;
/** 地図の中の 1 つだけを、サーバの時刻にする (アプリの seen.<自分> と同じ書きかた) */
const see = (path, who) => ({
  update: { name: `${DB}/documents/${path}`, fields: {} }, updateMask: { fieldPaths: [] },
  updateTransforms: [{ fieldPath: `seen.${who}`, setToServerValue: "REQUEST_TIME" }], currentDocument: { exists: true },
});
const create = (who, path, data) => commit(who, [write(path, data, { exists: false })]);
const update = (who, path, data) => commit(who, [write(path, data, { mask: true, exists: true })]);
const remove = (who, path) => commit(who, [{ delete: `${DB}/documents/${path}` }]);
const read = async (who, path) => (await fetch(`${DOCS}/${path}`, { headers: head(who) })).status;
const query = async (who, collection, where) => {
  const r = await fetch(`${DOCS}:runQuery`, { method: "POST", headers: head(who), body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collection }], ...(where ? { where } : {}) } }) });
  return r.status;
};

/** 書きこみの ID は 20 字。見分けやすい名前を、後ろを埋めて使う */
const id = (s) => `articles/${s.padEnd(20, "0")}`;

let bad = 0, n = 0;
const check = async (name, want, got) => {
  const status = await got, ok = want ? status === 200 : status === 403;
  n++;
  if (!ok) bad++;
  if (!ok || process.env.VERBOSE) console.log(ok ? "○" : "×", want ? "許す" : "断る", name, status);
};
const yes = (name, got) => check(name, true, got), no = (name, got) => check(name, false, got);

const rules = await fetch(`${HOST}/emulator/v1/projects/${P}:securityRules`, { method: "PUT", body: JSON.stringify({ rules: { files: [{ name: "firestore.rules", content: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8") }] } }) });
if (!rules.ok) throw new Error(`ルールを読みこめません: ${await rules.text()}`);
await fetch(`${HOST}/emulator/v1/${DB}/documents`, { method: "DELETE", headers: head("owner") });

const base = { createdBy: "a", createdAt: NOW, signature: "あ", hand: 7, left: 0, top: 0, width: 200 };
const text = { ...base, kind: "text", content: "こんにちは", color: "white", size: 42, wipes: [] };
const draw = { ...base, kind: "draw", strokes: "x", height: 90, wipes: [] };
const photo = { ...base, kind: "photo", src: "/storage/bbs/photo/01ABC.jpg", ratio: 1.2, angle: 0.02, magnet: "red" };
const PAST = new Date(Date.now() - 60000);

// ---- 黒板の書きこみ ----
await Promise.all([
  yes("会員が字を書く", create("a", id("t1"), text)),
  yes("会員が絵を描く", create("a", id("d1"), draw)),
  yes("会員が写真を貼る", create("a", id("p1"), photo)),
  no("未ログインで書く", create(null, id("x1"), text)),
  no("ほかの人になりすまして書く", create("b", id("x2"), text)),
  no("書いた時刻をごまかす", create("a", id("x3"), { ...text, createdAt: PAST })),
  no("空の字", create("a", id("x4"), { ...text, content: "" })),
  no("長すぎる字", create("a", id("x5"), { ...text, content: "あ".repeat(1601) })),
  no("板のずっと外", create("a", id("x6"), { ...text, left: 99999 })),
  no("余計な項目", create("a", id("x7"), { ...text, html: "<b>" })),
  no("知らない種類", create("a", id("x8"), { ...text, kind: "html" })),
  no("外のサイトの写真", create("a", id("x9"), { ...photo, src: "https://example.com/a.jpg" })),
  no("上の階層をのぞく写真", create("a", id("x10"), { ...photo, src: "/storage/bbs/photo/../../x.jpg" })),
  no("大きすぎる写真", create("a", id("x11"), { ...photo, width: 900 })),
  no("大きすぎる絵", create("a", id("x12"), { ...draw, strokes: "x".repeat(80001) })),
  no("消した跡つきで書く", create("a", id("x13"), { ...text, wipes: ["1"] })),
  no("字のくせの種が小数", create("a", id("x14"), { ...text, hand: 0.5 })),
  no("字のくせの種がマイナス", create("a", id("x15"), { ...text, hand: -1 })),
  no("ID の頭に ~ を付ける", create("a", `articles/~${"0".repeat(19)}`, text)),
  no("短い ID", create("a", "articles/abc", text)),
  yes("X で入った会員が書く", create("c@twitter.com", id("t2"), { ...text, createdBy: "c" })),
  no("メールとパスワードで作った人が書く", create("d@password", id("x16"), { ...text, createdBy: "d" })),
  no("名のらずに入った人が書く", create("e@anonymous", id("x17"), { ...text, createdBy: "e" })),
]);
await Promise.all([
  yes("だれでも読める", read(null, id("t1"))),
  yes("だれでも一覧できる", query(null, "articles")),
  yes("ほかの会員がこすって消す", update("b", id("t1"), { wipes: ["0,0,10,10"] })),
  yes("ほかの会員が剥がす", update("b", id("p1"), { goneAt: NOW })),
  no("消した時刻をごまかす", update("b", id("d1"), { goneAt: PAST })),
  no("未ログインで消す", update(null, id("d1"), { goneAt: NOW })),
  no("ほかの人の字を書きかえる", update("b", id("t1"), { content: "うそ" })),
  no("ほかの人の字を動かす", update("b", id("t1"), { left: 10 })),
  no("持ち主を変える", update("b", id("t1"), { createdBy: "b" })),
  no("自分の字の、書いた人の名前を変える", update("a", id("t1"), { signature: "い" })),
  no("自分の字の、書いた時刻を変える", update("a", id("t1"), { createdAt: NOW })),
  no("自分の字を絵に変える", update("a", id("t1"), { kind: "draw", strokes: "x", height: 9 })),
  no("自分の絵の線を書きかえる", update("a", id("d1"), { strokes: "y" })),
  no("自分の写真を、べつの写真に変える", update("a", id("p1"), { src: "/storage/bbs/photo/02ABC.jpg" })),
  no("消した跡を増やしすぎる", update("b", id("d1"), { wipes: Array.from({ length: 401 }, () => "1") })),
  no("長すぎる消した跡", update("b", id("d1"), { wipes: ["x".repeat(300001)] })),
  no("字でない消した跡", update("b", id("d1"), { wipes: [{ a: 1 }] })),
]);
await Promise.all([
  yes("もどす", update("a", id("p1"), { goneAt: null })),
  no("未ログインで捨てる", remove(null, id("t1"))),
]);
// 書いた本人は、自分のものを直したり動かしたりできる
const MEND = { content: "こんばんは", color: "yellow", size: 48, left: 30, top: 20, width: 300, wipes: [] };
await yes("直す字を書く", create("a", id("t3"), text));
await yes("ほかの会員が一部を消す", update("b", id("t3"), { wipes: ["0,0,10,10"] }));
await Promise.all([
  no("未ログインで直す", update(null, id("t3"), MEND)),
  no("ほかの人が直す", update("b", id("t3"), MEND)),
  no("空にして直す", update("a", id("t3"), { ...MEND, content: "" })),
  no("長すぎる字に直す", update("a", id("t3"), { ...MEND, content: "あ".repeat(1601) })),
  no("消した跡を残したまま直す", update("a", id("t3"), { content: "こんばんは" })),
  no("板のずっと外へ動かす", update("a", id("d1"), { left: 99999 })),
  no("ほかの人が、絵を動かす", update("b", id("d1"), { left: 40, top: 10 })),
]);
await Promise.all([
  yes("自分の字を直す", update("a", id("t3"), MEND)),
  yes("自分の絵を動かす", update("a", id("d1"), { left: 40, top: 10 })),
  yes("一度もどした、自分の写真を動かす", update("a", id("p1"), { left: 500 })),
]);
await yes("直した字を、ほかの会員が消す", update("b", id("t3"), { goneAt: NOW }));
await no("消えた字を直す", update("a", id("t3"), { ...MEND, content: "おはよう" }));
await yes("消えた字を、もどす", update("b", id("t3"), { goneAt: null }));
await yes("もどした字を直す", update("a", id("t3"), MEND));
// 捨てられるのは、消した印が付いて 5 秒たってから
await yes("ほかの会員が消す", update("b", id("t1"), { goneAt: NOW }));
await Promise.all([
  no("印のないものを捨てる", remove("b", id("d1"))),
  no("もどしたものを捨てる", remove("b", id("p1"))),
  no("消してすぐに捨てる", remove("b", id("t1"))),
]);
const waited = new Promise((ok) => setTimeout(ok, 5400));

// ---- 板 ----
const right = (to, by = "a") => ({ side: "right", to, by });
const board = { left: -240, top: -60, right: 2160, bottom: 1140, base: [-240, -60, 2160, 1140], adds: [], smears: [], updatedAt: NOW, updatedBy: "a" };
const smear = { x: 10, y: 20, w: 300, h: 80, s: 0.5, t: Date.now(), c: 1, p: "PhtfAAAAAA==" };
const seal = (by) => ({ updatedBy: by, updatedAt: NOW });
await Promise.all([
  no("未ログインで板を作る", create(null, "boards/main", { ...board, right: 2760, adds: [right(2760)] })),
  no("何も広げずに作る", create("a", "boards/main", board)),
  no("はじめから大きすぎる板", create("a", "boards/main", { ...board, right: 9000, adds: [right(9000)] })),
  no("記録をつけずに広げる", create("a", "boards/main", { ...board, right: 2760 })),
  no("記録と広さが合わない", create("a", "boards/main", { ...board, right: 2760, adds: [right(2700)] })),
  no("数でない記録", create("a", "boards/main", { ...board, right: NaN, adds: [right(NaN)] })),
]);
await yes("広げる前の板に、くもりを残す", create("a", "boards/main", { ...board, smears: [smear] }));
await remove("owner", "boards/main");
await yes("会員が右へ広げる", create("a", "boards/main", { ...board, right: 2760, adds: [right(2760)] }));
const more = (to, by) => ({ right: to, adds: [right(2760), right(to, by)], ...seal(by) });
await Promise.all([
  no("板をちぢめる", update("b", "boards/main", more(2160, "b"))),
  no("一度に広げすぎる", update("b", "boards/main", more(6000, "b"))),
  no("上限をこえる", update("b", "boards/main", more(12000, "b"))),
  no("ほかの人の名で広げる", update("b", "boards/main", more(3360, "a"))),
  no("広さの数だけを変える", update("b", "boards/main", { right: 3360, ...seal("b") })),
  no("前の記録を書きかえる", update("b", "boards/main", { right: 3360, adds: [right(2200), right(3360, "b")], ...seal("b") })),
  no("二つの辺をいっしょに動かす", update("b", "boards/main", { ...more(3360, "b"), bottom: 1740 })),
  no("記録を消す", update("b", "boards/main", { adds: [], ...seal("b") })),
  no("ありえない大きさのくもり", update("b", "boards/main", { smears: [{ ...smear, w: 1e9 }], ...seal("b") })),
  no("ずっと先の時刻のくもり", update("b", "boards/main", { smears: [{ ...smear, t: Date.now() + 1e10 }], ...seal("b") })),
  no("色の番号が大きすぎるくもり", update("b", "boards/main", { smears: [{ ...smear, c: 9 }], ...seal("b") })),
  no("道が長すぎるくもり", update("b", "boards/main", { smears: [{ ...smear, p: "A".repeat(1601) }], ...seal("b") })),
  no("道が文字でないくもり", update("b", "boards/main", { smears: [{ ...smear, p: 5 }], ...seal("b") })),
  no("よけいな項目のあるくもり", update("b", "boards/main", { smears: [{ ...smear, by: "a" }], ...seal("b") })),
  no("くもりをまとめて足す", update("b", "boards/main", { smears: [smear, smear, smear], ...seal("b") })),
  no("板を捨てる", remove("a", "boards/main")),
  no("べつの板を作る", create("a", "boards/other", board)),
  yes("だれでも板を見られる", read(null, "boards/main")),
]);
await yes("べつの会員がさらに広げる", update("b", "boards/main", more(3360, "b")));
await yes("上へ広げる", update("a", "boards/main", { top: -660, adds: [right(2760), right(3360, "b"), { side: "top", to: -660, by: "a" }], ...seal("a") }));
await yes("くもりを残す", update("b", "boards/main", { smears: [smear], ...seal("b") }));
// 24 回を超えたら、いちばん古い記録を、はじめの板に合わせる
const long = Array.from({ length: 24 }, (_, i) => right(2360 + i * 200));
await commit("owner", [write("boards/main", { ...board, right: 6960, adds: long })]);
await no("25 個めの記録", update("a", "boards/main", { right: 7160, adds: [...long, right(7160)], ...seal("a") }));
await yes("古い記録をまとめて広げる", update("a", "boards/main", { right: 7160, base: [-240, -60, 2360, 1140], adds: [...long.slice(1), right(7160)], ...seal("a") }));

// ---- プロフィール ----
const me = { nickname: "はるか", photoUrl: null, text: "本文", short: "ひとこと", hand: 3 };
await yes("自分のプロフィールを作る", create("a", "profiles/a", me));
await Promise.all([
  yes("だれでも読める", read(null, "profiles/a")),
  yes("自分のを直す", update("a", "profiles/a", { goal: "旅" })),
  no("ほかの人のを直す", update("b", "profiles/a", { goal: "旅" })),
  no("ほかの人のを作る", create("b", "profiles/c", me)),
  no("名前なし", create("b", "profiles/b", { ...me, nickname: "" })),
  no("長すぎる紹介文", create("b", "profiles/b", { ...me, text: "あ".repeat(3001) })),
  no("余計な項目", create("b", "profiles/b", { ...me, admin: true })),
  no("ほかの人のを捨てる", remove("b", "profiles/a")),
]);

// ---- 手紙 ----
const note = { members: ["a", "b"], updatedAt: NOW, last: { text: "やあ", sender: "a" } };
const PLACE = "sessions/s1";
const talk = { content: "やあ", sender: "a", createdAt: NOW };
await yes("ノートとはじめの1通を同時に書く", commit("a", [write("sessions/s1", note, { exists: false }), write("sessions/s1/talks/k1", talk, { exists: false })]));
await Promise.all([
  yes("相手が返事を書く", create("b", "sessions/s1/talks/k2", { ...talk, sender: "b" })),
  yes("読んだ印をつける", commit("b", [see(PLACE, "b")])),
  no("読んだ時刻をごまかす", update("b", PLACE, { seen: { b: PAST } })),
  no("相手の読んだ印をつける", commit("b", [see(PLACE, "a")])),
  no("最後の一通を、相手の名で書く", update("b", PLACE, { last: { text: "うそ", sender: "a" } })),
  yes("最後の一通を、自分の名で書く", update("b", PLACE, { last: { text: "ほんと", sender: "b" }, updatedAt: NOW })),
  no("ノートの時刻をごまかす", update("b", PLACE, { updatedAt: PAST })),
  no("手紙の時刻をごまかす", create("a", "sessions/s1/talks/x3", { ...talk, createdAt: PAST })),
  yes("相手が読む", read("b", "sessions/s1/talks/k1")),
  yes("自分のノートだけを一覧する", query("a", "sessions", { fieldFilter: { field: { fieldPath: "members" }, op: "ARRAY_CONTAINS", value: { stringValue: "a" } } })),
  no("ほかの人がノートを読む", read("c", "sessions/s1")),
  no("ほかの人が手紙を読む", read("c", "sessions/s1/talks/k1")),
  no("未ログインで手紙を読む", read(null, "sessions/s1/talks/k1")),
  no("ほかの人が手紙を足す", create("c", "sessions/s1/talks/x1", { ...talk, sender: "c" })),
  no("相手になりすまして書く", create("a", "sessions/s1/talks/x2", { ...talk, sender: "b" })),
  no("だれのでも一覧する", query("c", "sessions")),
  no("手紙を書きかえる", update("a", "sessions/s1/talks/k1", { content: "うそ" })),
  no("相手を入れかえる", update("a", "sessions/s1", { members: ["a", "c"] })),
  no("自分のいないノートを作る", create("c", "sessions/x1", note)),
  no("3人のノートを作る", create("a", "sessions/x2", { ...note, members: ["a", "b", "c"] })),
  no("自分ひとりのノートを作る", create("a", "sessions/x3", { ...note, members: ["a", "a"] })),
  no("ほかの人がノートを捨てる", remove("c", "sessions/s1")),
]);
await yes("手紙を捨てる", remove("b", "sessions/s1/talks/k1"));
await yes("ノートを捨てる", remove("b", "sessions/s1"));

// ---- ルールの無い所は、だれにも開かない ----
await Promise.all([
  no("ルールのない所へ書く", create("a", "secrets/x", { a: 1 })),
  no("ルールのない所を読む", read("a", "secrets/x")),
  no("自分の id の付いた所でも、ルールが無ければ書けない", create("a", "others/a", { a: 1 })),
]);

await waited;
await yes("5 秒たてば、だれのものでも捨てられる", remove("c", id("t1")));

console.log(bad ? `× ${n} 件のうち ${bad} 件が思ったとおりでない` : `○ ${n} 件すべて思ったとおり`);
process.exit(bad ? 1 : 0);
