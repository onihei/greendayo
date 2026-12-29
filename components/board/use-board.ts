"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { MAGNETS, type Article, type ArticleInput, type ChalkColor } from "@/types/article";
import { FIRST_BOARD, SIDES, boardBounds, sideIndex, type Board, type Side, type Smear } from "@/types/board";
import type { Profile } from "@/types/profile";
import { BoardEngine, type Tool } from "@/lib/board/engine/engine";
import { handSeed } from "@/lib/board/hand";
import { addWipe, idOf, loadHeld, overArticles, overBoard, saveHeld, settled, type Held } from "@/lib/board/held";
import { loadLast, saveLast } from "@/lib/board/last";
import { splitChars } from "@/lib/board/layout";
import { useLate, useStuck } from "@/lib/pending";
import { BOARD, CHALK, ERASER } from "@/lib/board/tuning";
import { clock } from "@/lib/clock";
import { auth } from "@/lib/firebase";
import { shrinkImage, toJpeg } from "@/lib/image-resize";
import { deleteUploaded, uploadFile, whyNot } from "@/lib/upload-client";
import {
  createArticle, deleteArticle, hideArticle, newArticleId, observeArticles, restoreArticle, rewriteArticle, wipeArticle,
} from "@/lib/firestore/articles";
import { addSmear, extendBoard, observeBoard } from "@/lib/firestore/board";
import { useMyProfile } from "@/lib/hooks/use-my-profile";
import { useUiStore } from "@/stores/ui";
import { guestHand } from "@/lib/board/guest";
import { synth } from "@/lib/sound";

type TextArticle = Extract<Article, { kind: "text" }>;
type TextInput = Extract<ArticleInput, { kind: "text" }>;
/** 打っている字。from から to までは変換中、caret はカーソルの所 (字の番号)。of は、書き直しているもとの字 */
export type Writing = { x: number; y: number; text: string; from: number; to: number; caret: number; of: TextArticle | null };
/** 入力欄での、変換中の範囲とカーソル。raw の中の位置 */
export type Typing = { at: number; len: number } | null;
export type Toast = { key: number; text: string; undo?: () => void; all?: boolean; bad?: boolean; more?: { text: string; run: () => void } };
/** 手もとだけの変更があるときの知らせ。back は、消したのをやめる */
export type Waiting = { text: string; send: string; back?: { text: string; run: () => void } };
/** 入力欄の動かしかた。text を渡すと中身を入れかえて打てるようにし、at だけならカーソルを動かす。null なら閉じる */
export type Pen = (p: { text?: string; at?: number } | null) => void;

type Rub = { id: string; wipes: string[]; gone: boolean };
/** 続けて消したものは、まとめて戻せる */
type Rubbed = { a: Article; wipes: string[]; gone: boolean; /** 手もとだけの変更なら、その前の形 */ prior: Held[] | null; acked: Promise<number>; smear: Smear | null };
type Batch = { items: Map<string, Rubbed>; timer?: ReturnType<typeof setTimeout> };

/** 消した印が付いてから、この秒は捨てられない (firestore.rules と同じ 5 秒に、ひと息足す) */
const REST = 5.6;
/** 消した人が片付ける前に閉じたものを、代わりに片付けるまでの秒 */
const STALE = 60;

const sleep = (s: number) => new Promise((ok) => setTimeout(ok, s * 1000));
const clip = (s: string) => splitChars(s).slice(0, CHALK.maxChars).join("");
const count = (n: number, unit = "つ") => `${n} ${unit === "つ" && n > 9 ? "個" : unit}`;
export const lengthOf = (px: number): string => {
  const cm = Math.round(px * BOARD.cm);
  return cm < 100 ? `${cm}cm` : `${(cm / 100).toFixed(1)}m`;
};

/** 書きこみを本当に捨てる。写真なら、絵のファイルも捨てる */
async function discard(a: Article): Promise<void> {
  await deleteArticle(a.id);
  if (a.kind === "photo") await deleteUploaded(a.src).catch(() => {});
}

export function useBoard(canvas: RefObject<HTMLCanvasElement | null>, active: boolean, onView: (e: BoardEngine) => void, pen: Pen) {
  const engine = useRef<BoardEngine | null>(null);
  const [failed, setFailed] = useState(false);
  /** みんなの黒板 */
  const [remote, setRemote] = useState<Article[] | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  /** その上に重ねる、手もとの変更 */
  const [held, setHeldState] = useState<Held[]>([]);
  const [tool, setToolState] = useState<Tool>({ kind: "hand" });
  const [size, setSizeState] = useState<number>(CHALK.size);
  const [writing, setWriting] = useState<Writing | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [crowded, setCrowded] = useState(false);
  const stuck = useStuck();
  const arrived = useRef(new Set<string>());

  const { profile, loading } = useMyProfile();
  const login = useUiStore((s) => s.login);
  const openLogin = useUiStore((s) => s.openLogin);
  const poured = useUiStore((s) => s.poured);
  const seek = useUiStore((s) => s.seek);
  const carried = useUiStore((s) => s.carried);

  const articles = useMemo(() => remote && overArticles(remote, held), [remote, held]);
  const shown = useMemo(() => board && overBoard(board, held), [board, held]);

  // エンジンや時計から呼ばれる関数は、いつも最新の値を見られるようにする
  const live = useRef({
    articles: [] as Article[], remote: null as Article[] | null, board: FIRST_BOARD as Board, held: [] as Held[],
    tool, size, writing, profile, loading, photo: null as HTMLCanvasElement | null, color: "white" as ChalkColor, back: false,
    /** ログインできたら、手もとの変更を送る / 写真を貼る */
    willSend: false, willPaste: false,
  });
  Object.assign(live.current, { articles: articles ?? [], remote, board: board ?? FIRST_BOARD, tool, size, writing, profile, loading });
  const viewRef = useRef(onView);
  viewRef.current = onView;

  const setHeld = useCallback((f: (h: Held[]) => Held[]) => {
    const next = f(live.current.held);
    if (next === live.current.held) return;
    live.current.held = next;
    setHeldState(next);
    saveHeld(next);
  }, []);
  useEffect(() => setHeld((h) => (h.length ? h : loadHeld())), [setHeld]);
  useEffect(() => setHeld((h) => settled(h, remote, arrived.current, board)), [remote, board, setHeld]);

  const say = useCallback((text: string, more: Omit<Toast, "key" | "text"> = {}) => setToast({ key: Date.now() + Math.random(), text, ...more }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((c) => (c?.key === toast.key ? null : c)), (toast.undo ? ERASER.undo : 3.6) * 1000);
    return () => clearTimeout(t);
  }, [toast]);
  const sorry = useCallback((e: unknown, text: string) => {
    console.error(e);
    say(text, { bad: true });
  }, [say]);

  // ---- 消す・剥がす ----

  const batch = useRef<Batch | null>(null);

  /** 戻せる時間が過ぎたら、本当に捨てる */
  const settle = (g: Batch) => {
    if (batch.current === g) batch.current = null;
    for (const r of g.items.values()) {
      if (!r.gone || r.prior) continue;
      void r.acked.then(async (at) => {
        await sleep(Math.max(0, REST - (performance.now() - at) / 1000));
        await discard(r.a);
        if (r.smear && live.current.profile) await addSmear(r.smear, live.current.profile.userId);
      }).catch((e) => console.error(e));
    }
  };

  const unrub = (g: Batch) => {
    clearTimeout(g.timer);
    if (batch.current === g) batch.current = null;
    for (const [id, r] of g.items) {
      engine.current?.bringBack(id);
      if (r.prior) setHeld((h) => [...h.filter((x) => idOf(x) !== id), ...r.prior!]);
      else restoreArticle(id, r.wipes).catch((e) => sorry(e, "戻せませんでした。"));
    }
    setRemote((l) => l && [...l]);
    setToast(null);
  };

  const rub = (list: Rub[], from: Article[]) => {
    const g: Batch = (batch.current ??= { items: new Map() });
    for (const l of list) {
      const a = from.find((x) => x.id === l.id);
      if (!a) continue;
      // まだ手もとにしか無いものは、だれでもその場で消せる
      const draft = live.current.held.some((h) => h.k === "post" && !h.sent && h.a.id === l.id);
      const known = g.items.get(l.id);
      const r: Rubbed = known ?? {
        a, wipes: [], gone: false, smear: null, acked: Promise.resolve(0),
        prior: draft || !live.current.profile ? live.current.held.filter((h) => idOf(h) === l.id) : null,
      };
      g.items.set(l.id, r);
      r.wipes.push(...l.wipes);
      r.gone ||= l.gone;
      if (r.prior) {
        setHeld((h) => (draft && l.gone ? h.filter((x) => idOf(x) !== l.id) : addWipe(h, l.id, l.wipes, l.gone)));
        continue;
      }
      if (l.gone) r.smear = engine.current?.smearOf(a) ?? null;
      r.acked = (l.gone ? hideArticle(l.id, l.wipes) : wipeArticle(l.id, l.wipes)).then(() => performance.now());
      r.acked.catch((e) => {
        engine.current?.bringBack(l.id);
        setRemote((x) => x && [...x]);
        sorry(e, "消せませんでした。もう一度ためしてください。");
      });
    }
    if (!g.items.size) return;
    clearTimeout(g.timer);
    g.timer = setTimeout(() => settle(g), (ERASER.undo + 0.4) * 1000);
    const gone = [...g.items.values()].filter((r) => r.gone);
    const text = !gone.length ? "一部を消しました"
      : gone.length > 1 ? `${gone.length}${gone.length < 10 ? "つ" : "個"}消しました`
        : gone[0].a.kind === "photo" ? "写真を剥がしました" : "消しました";
    say(text, { undo: () => unrub(g), all: g.items.size > 1 });
  };

  // 消した人が片付ける前に閉じてしまったものを、代わりに片付ける。端末の時計は当てにせず、ここで見てからの長さを測る
  const sweeps = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const sweep = (gone: Article[]) => {
    const ids = new Set(gone.map((a) => a.id)), m = sweeps.current;
    for (const [id, t] of m) {
      if (ids.has(id)) continue;
      clearTimeout(t);
      m.delete(id);
    }
    // みんながいっせいに片付けないように、少しずらす
    for (const a of gone) if (!m.has(a.id)) m.set(a.id, setTimeout(() => {
      if (live.current.profile && !batch.current?.items.has(a.id)) void discard(a).catch(() => {});
    }, (STALE + Math.random() * 20) * 1000));
  };

  // ---- 送る ----

  /** 会員の書きこみを送る。返事が来るまでは手もとにも置いておき、だめなら「まだ」に戻す。届いたら true */
  const post = useCallback(async (a: ArticleInput, me: Profile): Promise<boolean> => {
    engine.current?.keep(a.id);
    const mine = (x: Held) => x.k === "post" && x.a.id === a.id;
    setHeld((h) => [...h.filter((x) => !mine(x)), { k: "post", a, at: Date.now(), sent: true }]);
    try {
      await createArticle({ ...a, createdBy: me.userId, signature: me.nickname, hand: me.hand ?? a.hand });
      setHeld((h) => (h.some(mine) ? h.filter((x) => !mine(x)) : h));
      return true;
    } catch (e) {
      setHeld((h) => h.map((x) => (mine(x) ? { ...x, sent: false } : x)));
      sorry(e, "書きこみを残せませんでした。");
      return false;
    }
  }, [setHeld, sorry]);

  const extTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** 手もとで広げた板を、みんなの板にする */
  const commitExtends = useCallback(async () => {
    clearTimeout(extTimer.current);
    const me = live.current.profile;
    const list = live.current.held.flatMap((h) => (h.k === "extend" && !h.sent ? [h] : []));
    if (!me || !list.length) return;
    setHeld((h) => h.map((x) => (x.k === "extend" ? { ...x, sent: true } : x)));
    try {
      for (const h of list) await extendBoard(h.side, h.to, me.userId);
    } catch (e) {
      setHeld((h) => h.map((x) => (x.k === "extend" ? { ...x, sent: false, failed: true } : x)));
      sorry(e, "広げた所を、まだ送れていません。");
    }
  }, [setHeld, sorry]);

  const send = useCallback((a: ArticleInput) => {
    const me = live.current.profile;
    if (me) {
      // 広げたばかりの所に書いたときは、先に板を送る
      void commitExtends();
      void post(a, me);
      return;
    }
    setHeld((h) => [...h, { k: "post", a, at: Date.now() }]);
    if (live.current.loading) live.current.willSend = true;
  }, [commitExtends, post, setHeld]);

  /** 描いた絵を送る。手がすべって引いた線を、すぐに消せるようにする */
  const sketch = (a: ArticleInput) => {
    send(a);
    say("絵をかきました", {
      undo: () => {
        setToast(null);
        const h = live.current.held.find((x) => x.k === "post" && x.a.id === a.id);
        if (h && !(h.k === "post" && h.sent)) setHeld((l) => l.filter((x) => x !== h));
        else {
          engine.current?.spend(a.id);
          hideArticle(a.id).then(() => sleep(REST)).then(() => deleteArticle(a.id)).catch((e) => {
            engine.current?.bringBack(a.id);
            setRemote((l) => l && [...l]);
            sorry(e, "消せませんでした。もう一度ためしてください。");
          });
        }
      },
    });
  };

  /** 手もとの変更を、まとめて送る。広げた板、書いたもの、消したものの順 */
  const sendAll = useCallback(() => {
    const me = live.current.profile;
    if (!me) return;
    live.current.willSend = false;
    void commitExtends();
    const { held: all, remote: list } = live.current;
    const sent = all.flatMap((h) => (h.k === "post" && !h.sent ? [post(h.a, me)] : []));
    const wipes = all.filter((h) => h.k === "wipe");
    if (sent.length && !wipes.length) void Promise.all(sent).then((ok) => { if (ok.every(Boolean)) say("みんなの黒板に残しました"); });
    if (!wipes.length) return;
    // 印が付いて返ってくるまで、消したものが一瞬もどって見えないようにする
    for (const w of wipes) if (w.gone) engine.current?.spend(w.id);
    setHeld((h) => h.filter((x) => x.k !== "wipe"));
    rub(wipes, [...(list ?? []), ...live.current.articles]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commitExtends, post, say, setHeld]);

  // エンジンを作る
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    let E: BoardEngine;
    try {
      E = new BoardEngine(c, {
        pick: (id) => setPicked(id),
        write: (x, y) => begin(x, y),
        drawn: (a) => sketch(a),
        wiped: (list) => rub(list, live.current.articles),
        peeled: (id) => {
          setPicked(null);
          rub([{ id, wipes: [], gone: true }], live.current.articles);
        },
        crowd: setCrowded,
        key: (what) => void (what === "put" ? keysRef.current.paste() : keysRef.current.dropPhoto()),
        view: () => viewRef.current(E),
        broken: () => setFailed(true),
      }, newArticleId);
    } catch (e) {
      console.error(e);
      setFailed(true);
      return;
    }
    engine.current = E;
    E.sfx = synth;
    if (process.env.NODE_ENV !== "production") (window as unknown as { __board: BoardEngine }).__board = E;
    E.clock = clock;
    const last = loadLast();
    E.setBoard(overBoard(last.board, loadHeld()), false);
    E.lastAt = last.at;
    const fit = () => {
      const r = c.getBoundingClientRect();
      if (r.width > 0) E.resize(r.width, r.height, window.devicePixelRatio || 1);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    return () => {
      ro.disconnect();
      E.destroy();
      engine.current = null;
    };
    // エンジンは 1 度だけ作る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- みんなの黒板を見張る ----

  useEffect(() => observeBoard(setBoard, (e) => console.error(e)), []);
  useEffect(() => observeArticles((list, gone, there) => {
    arrived.current = there;
    setRemote(list);
    sweep(gone);
  }, (e) => {
    sorry(e, "黒板を読みこめませんでした。電波のよい所でもう一度ひらいてください。");
    setRemote([]);
  }), [sorry]);

  useEffect(() => {
    if (shown) engine.current?.setBoard(shown);
  }, [shown]);
  useEffect(() => {
    const E = engine.current;
    if (!E || !articles) return;
    E.setArticles(articles);
    E.setDuty([...new Set(articles.map((a) => a.signature).filter(Boolean).reverse())].slice(0, 2));
  }, [articles]);
  // 次に開いたとき、すぐに同じ板を見せられるようにする。字の大きさが決まるのを待ってから覚える
  useEffect(() => {
    if (!board || !articles) return;
    const t = setTimeout(() => saveLast({ board, at: engine.current?.home ?? null }), 1500);
    return () => clearTimeout(t);
  }, [board, articles]);

  useEffect(() => {
    engine.current?.setHidden(!active);
  }, [active]);

  useEffect(() => {
    const id = profile?.userId ?? "";
    engine.current?.setMe({ id, name: profile?.nickname ?? "", hand: profile ? profile.hand ?? handSeed(id) : guestHand() });
  }, [profile]);

  // ---- ログイン ----

  // 「みんなの黒板に残す」から入ったときだけ、入れたらそのまま送る。ほかの用で入ったときは、勝手に公開しない
  // (ログインの窓が閉じるまで待つ。メールアドレスの無い X のアカウントは、いちど入ってから断られるため)
  useEffect(() => {
    if (loading || login) return;
    if (!profile) live.current.willSend = false;
    else {
      if (live.current.willSend) sendAll();
      if (live.current.willPaste) void paste();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, loading, login, sendAll]);
  useEffect(() => {
    if (!login && !auth.currentUser) live.current.willSend = live.current.willPaste = false;
  }, [login]);

  // ページを離れるときは、広げた板を待たずに送る
  useEffect(() => {
    const f = () => { if (document.hidden) void commitExtends(); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, [commitExtends]);

  // みんなの黒板か、手もとの変更を送る相手がまだ分からないとき。長く待たせるなら、そう知らせる
  const late = useLate(remote === null || (loading && held.length > 0));

  const waiting = useMemo((): Waiting | null => {
    if (late) return { text: late === "slow" ? "黒板を読みこんでいます" : "電波を待っています", send: "" };
    if (stuck) return { text: "電波がないので、まだみんなに届いていません", send: "" };
    if (loading) return null;
    // 会員が広げたばかりの板は、少したつと自動で送る
    const list = held.filter((h) => (h.k === "extend" ? !h.sent && (!profile || h.failed) : h.k === "wipe" || !h.sent));
    if (!list.length) return null;
    const posts = list.flatMap((h) => (h.k === "post" ? [h.a.kind] : [])), wipes = list.filter((h) => h.k === "wipe"), wide = list.some((h) => h.k === "extend");
    const drop = (what: Held[]) => () => {
      for (const h of what) if (h.k === "wipe") engine.current?.bringBack(h.id);
      setHeld((h) => h.filter((x) => !what.includes(x)));
    };
    // 1 種類だけなら、そのまま言う。混ざっているときは、何を送るのかを数で言う
    if (!wipes.length && !wide) return { text: "まだ自分にしか見えません", send: "みんなの黒板に残す" };
    if (!posts.length && !wide) return { text: "消したのは、自分の画面だけです", send: "みんなの黒板から消す", back: { text: "もどす", run: drop(list) } };
    if (!posts.length && !wipes.length) return { text: "広げたのは、自分の画面だけです", send: "みんなで使う", back: { text: "もどす", run: drop(list) } };
    const text = posts.filter((k) => k === "text").length, drawn = posts.filter((k) => k === "draw").length, stuckOn = posts.filter((k) => k === "photo").length;
    const what = [text && `書いた字 ${count(text)}`, drawn && `かいた絵 ${count(drawn, "枚")}`, stuckOn && `写真 ${count(stuckOn, "枚")}`, wide && "広げた板", wipes.length && `消したもの ${count(wipes.length)}`].filter(Boolean);
    return {
      text: `${what.join("・")}。まだ自分の画面だけです`, send: "みんなの黒板に残す",
      back: wipes.length ? { text: "消したほうはもどす", run: drop(wipes) } : undefined,
    };
  }, [held, late, loading, stuck, profile, setHeld]);

  const keepWaiting = useCallback(() => {
    if (live.current.profile) {
      sendAll();
      return;
    }
    live.current.willSend = true;
    const kinds = new Set(live.current.held.map((h) => h.k));
    openLogin(kinds.has("post") ? "ログインすると、みんなの黒板に残せます。"
      : kinds.has("wipe") ? "ログインすると、みんなの黒板からも消せます。" : "ログインすると、広げた所をみんなで使えます。");
  }, [openLogin, sendAll]);

  // ---- 字 ----

  const putBack = () => {
    if (!live.current.back) return;
    live.current.back = false;
    setToolState({ kind: "hand" });
    engine.current?.setTool({ kind: "hand" });
  };

  /** 直した字を残す。みんなの板にあるものは、同じ場所で書きかわる */
  const mend = useCallback((a: TextInput, old: TextArticle) => {
    const same = (["content", "color", "size", "left", "top", "width"] as const).every((k) => a[k] === old[k]);
    if (same && !old.wipes.length) return;
    // 書き直しているあいだに、だれかに消されていたら、新しく書いたことにする
    if (!live.current.articles.some((x) => x.id === old.id)) {
      send({ ...a, id: newArticleId() });
      return;
    }
    const put = (v: TextInput): Promise<void> => {
      if (live.current.held.some((h) => h.k === "post" && !h.sent && h.a.id === v.id)) {
        setHeld((h) => h.map((x) => (x.k === "post" && x.a.id === v.id ? { ...x, a: v } : x)));
        return Promise.resolve();
      }
      return rewriteArticle(v);
    };
    put(a).catch((e) => sorry(e, "書き直せませんでした。もう一度ためしてください。"));
    const { createdAt: _t, old: _o, ...before } = old;
    say("書き直しました", {
      undo: () => {
        setToast(null);
        engine.current?.bringBack(old.id);
        put({ ...before, wipes: [] }).catch((e) => sorry(e, "戻せませんでした。"));
      },
    });
  }, [say, send, setHeld, sorry]);

  const finish = useCallback(() => {
    const w = live.current.writing;
    if (!w) return;
    live.current.writing = null;
    const a = engine.current?.finishText() ?? null;
    setWriting(null);
    putBack();
    // iPhone では、閉じないとキーボードだけが残る
    pen(null);
    if (a?.kind !== "text") return;
    if (w.of) mend({ ...a, createdBy: w.of.createdBy, signature: w.of.signature, hand: w.of.hand }, w.of);
    else send(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mend, send]);

  const chalkOf = (t: Tool): ChalkColor => (t.kind === "chalk" ? t.color : live.current.color);
  /** いまの文と、変換中の範囲、カーソルを、板の字に伝える */
  const show = (w: Writing) => {
    live.current.writing = w;
    setWriting(w);
    engine.current?.setText({ text: w.text, from: w.from, to: w.to, caret: w.caret, color: chalkOf(live.current.tool), size: live.current.size });
  };

  /** チョークを手に取って、(x, y) から書きはじめる。of を渡すと、その字を書き直す */
  const start = (x: number, y: number, { color, of = null }: { color?: ChalkColor; of?: TextArticle | null } = {}) => {
    const E = engine.current;
    if (!E) return;
    let t = live.current.tool;
    if (t.kind !== "chalk" || (color && t.color !== color)) {
      // 手ぶらで触ったときは、さっきのチョークを取って書き、書き終えたら置く
      if (t.kind !== "chalk") live.current.back = true;
      t = { kind: "chalk", color: color ?? live.current.color };
      live.current.tool = t;
      setToolState(t);
      E.setTool(t);
    }
    const text = of?.content ?? "", n = splitChars(text).length;
    const at = E.beginText(x, y, { text, from: n, to: n, caret: n, color: t.color, size: live.current.size }, of?.id);
    setPicked(null);
    setCrowded(false);
    show({ ...at, text, from: n, to: n, caret: n, of });
  };

  /** 自分の書いた字を書き直す */
  const edit = (a: Article) => {
    if (a.kind !== "text") return;
    unpick();
    setToast(null);
    setSizeState(a.size);
    live.current.size = a.size;
    start(a.left, a.top, { color: a.color, of: a });
    pen({ text: a.content });
  };

  const begin = (x: number, y: number) => {
    const w = live.current.writing;
    if (w) {
      // 書いているものを触ったら、そこへカーソルを動かす (閉じたキーボードも、これで開く)
      const at = engine.current?.gapOf(x, y) ?? null;
      if (at !== null) {
        pen({ at });
        return;
      }
      finish();
      // 書いている途中にほかを触ったら、まず書き終える
      if (w.text.trim()) return;
    }
    start(x, y);
    pen({ text: "" });
  };

  /** 入力欄が変わった。soft は変換中の範囲、sel はカーソル */
  const type = useCallback((raw: string, soft: Typing, sel: number) => {
    const w = live.current.writing;
    if (!w) return;
    const text = clip(raw), all = splitChars(text).length;
    const at = (u: number) => Math.min(all, splitChars(raw.slice(0, u)).length);
    const caret = at(sel);
    show({ ...w, text, caret, from: soft ? at(soft.at) : all, to: soft ? at(soft.at + soft.len) : all });
  }, []);

  const setSize = useCallback((s: number) => {
    setSizeState(s);
    live.current.size = s;
    if (live.current.writing) show(live.current.writing);
  }, []);

  const setTool = useCallback((t: Tool) => {
    const w = live.current.writing;
    // 手ぶらで書きはじめた人は、途中で色を変えても、書き終えたら手ぶらに戻る
    if (!w || t.kind !== "chalk") live.current.back = false;
    if (w && t.kind === "chalk") engine.current?.setText({ text: w.text, from: w.from, to: w.to, caret: w.caret, color: t.color, size: live.current.size });
    else if (w) finish();
    if (t.kind === "chalk") live.current.color = t.color;
    live.current.tool = t;
    setToolState(t);
    setPicked(null);
    engine.current?.setTool(t);
  }, [finish]);

  /** 書くのをやめる。書きかけがあれば、少しのあいだは戻せる */
  const cancel = useCallback(() => {
    const w = live.current.writing, t = live.current.tool;
    const color = t.kind === "chalk" ? t.color : live.current.color;
    engine.current?.cancelText();
    live.current.writing = null;
    setWriting(null);
    putBack();
    pen(null);
    if (!w?.text.trim() || w.text === w.of?.content) return;
    say(w.of ? "書き直すのをやめました" : "書きかけを消しました", {
      undo: () => {
        setToast(null);
        start(w.x, w.y + live.current.size * 0.65, { color, of: w.of });
        type(w.text, null, w.text.length);
        pen({ text: w.text });
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [say, type]);

  // ---- 写真 ----

  const choose = useCallback(async (file: File) => {
    try {
      const c = await shrinkImage(file, 1280);
      const ratio = Math.min(1.5, Math.max(0.56, c.height / c.width));
      live.current.photo = c;
      setTool({ kind: "hand" });
      const magnet = MAGNETS[Math.floor(Math.random() * MAGNETS.length)];
      engine.current?.beginPlace(c, ratio, magnet);
      setPlacing(true);
      if (engine.current) viewRef.current(engine.current);
    } catch (e) {
      sorry(e, "この写真は開けませんでした。ほかの写真でためしてください。");
    }
  }, [sorry, setTool]);

  const paste = useCallback(async () => {
    const E = engine.current, c = live.current.photo;
    if (!E || !c) return;
    if (!live.current.profile) {
      live.current.willPaste = true;
      openLogin("ログインすると、写真をみんなの黒板に貼れます。");
      return;
    }
    live.current.willPaste = false;
    const a = E.finishPlace();
    setPlacing(false);
    live.current.photo = null;
    if (!a) return;
    try {
      const src = await uploadFile(await toJpeg(c), "bbs");
      send({ ...a, src });
    } catch (e) {
      // 置いた所に戻して、もう一度貼れるようにする
      E.forget(a.id);
      live.current.photo = c;
      E.beginPlace(c, a.ratio, a.magnet, a);
      setPlacing(true);
      sorry(e, whyNot(e));
      canvas.current?.focus({ preventScroll: true });
    }
  }, [canvas, openLogin, sorry, send]);

  /** 写真は会員しか貼れない。選んでから断られないように、先に伝える。貼れるなら true */
  const canPaste = useCallback(() => {
    if (live.current.profile || live.current.loading) return true;
    say("写真を貼るには、ログインが要ります", { more: { text: "ログイン", run: () => { setToast(null); openLogin("ログインすると、写真をみんなの黒板に貼れます。"); } } });
    return false;
  }, [openLogin, say]);

  const dropPhoto = useCallback(() => {
    engine.current?.cancelPlace();
    live.current.photo = null;
    live.current.willPaste = false;
    setPlacing(false);
  }, []);

  const keysRef = useRef({ paste, dropPhoto });
  keysRef.current = { paste, dropPhoto };

  // ---- 選んだもの ----

  const pickedArticle = useMemo(() => articles?.find((a) => a.id === picked) ?? null, [articles, picked]);
  /** まだ自分にしか見えないもの */
  const draft = !!picked && held.some((h) => h.k === "post" && !h.sent && h.a.id === picked);
  /** 自分の書いた字なら、書き直せる */
  const mendable = pickedArticle?.kind === "text" && !pickedArticle.old && (draft || (!!profile && pickedArticle.createdBy === profile.userId));
  const remove = useCallback((a: Article) => {
    setPicked(null);
    engine.current?.select(null);
    if (a.kind === "photo") engine.current?.peel(a.id);
    else {
      engine.current?.wipeOut(a.id);
      rub([{ id: a.id, wipes: [], gone: true }], [a]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unpick = useCallback(() => {
    setPicked(null);
    engine.current?.select(null);
  }, []);

  /** その書きこみを見せて、丸で囲む。pick なら吹き出しも出す */
  const goto = useCallback((id: string, pick = true) => {
    engine.current?.focus(id);
    engine.current?.select(id);
    if (pick) setPicked(id);
  }, []);

  // ---- よその画面から ----

  const opened = articles !== null;
  useEffect(() => {
    if (!active || !opened || (!poured && !seek && !carried)) return;
    // 板が見えて、最初の場所が決まってから
    const t = setTimeout(() => {
      const E = engine.current;
      if (!E) return;
      if (seek) goto(seek);
      else if (carried) void choose(carried);
      else if (poured) {
        finish();
        const words = clip(poured);
        const put = (): boolean => {
          const at = E.spotFor(words, CHALK.size);
          if (!at) return false;
          setSize(CHALK.size);
          start(at.x, at.y);
          type(words, null, words.length);
          pen({ text: words });
          return true;
        };
        // 空きが無いときも、持ってきた文は捨てない
        const side = SIDES.find((s) => s === "right" && E.canExtend(s)) ?? SIDES.find((s) => E.canExtend(s));
        if (!put()) say("空いている所がありません", side && {
          more: {
            text: "広げて書く",
            run: () => {
              setToast(null);
              void E.extendOne(side).then((to) => {
                extendedRef.current(side, to);
                setTimeout(put, 60);
              });
            },
          },
        });
      }
      useUiStore.setState({ poured: null, seek: null, carried: null });
    }, 420);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, opened, poured, seek, carried]);

  // ---- 広げる ----

  /** 手もとで広げ、戻せる時間が過ぎてから送る。板は、いちど送ると小さくできない */
  const extended = useCallback((side: Side, to: number | null) => {
    const E = engine.current;
    if (!E) return;
    if (to === null) {
      if (!E.canExtend(side)) say("こちら側は、これ以上広げられません。");
      return;
    }
    setHeld((h) => [...h, { k: "extend", side, to }]);
    const mine = live.current.held.flatMap((h) => (h.k === "extend" && !h.sent ? [h] : []));
    const now = boardBounds(live.current.board), then = boardBounds(overBoard(live.current.board, mine));
    const by = Math.max(...now.map((v, i) => Math.abs(then[i] - v)), Math.abs(to - now[sideIndex(side)]));
    clearTimeout(extTimer.current);
    if (live.current.profile) extTimer.current = setTimeout(() => void commitExtends(), (ERASER.undo + 0.4) * 1000);
    say(`黒板を ${lengthOf(by)} 広げました`, {
      undo: () => {
        clearTimeout(extTimer.current);
        setHeld((h) => h.filter((x) => x.k !== "extend" || x.sent));
        setToast(null);
      },
      more: E.canExtend(side) ? { text: `もう ${lengthOf(BOARD.step)}`, run: () => void E.extendOne(side).then((v) => extendedRef.current(side, v)) } : undefined,
    });
  }, [commitExtends, say, setHeld]);
  const extendedRef = useRef(extended);
  extendedRef.current = extended;

  return {
    engine, failed, articles, tool, setTool, size, setSize, writing, crowded, type, finish, cancel, extended, waiting, keepWaiting,
    picked: pickedArticle, draft, mendable, edit, unpick, remove, goto, placing, canPaste, choose, paste, dropPhoto, toast,
  };
}
