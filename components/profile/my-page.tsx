"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveProfile } from "@/lib/firestore/profiles";
import { shrinkImage, toJpeg } from "@/lib/image-resize";
import { dropDraft, readDraft, settleDraft, writeDraft, writtenIn, type Draft, type Written } from "@/lib/profile/draft";
import { useStuck } from "@/lib/pending";
import { answered, QUESTIONS, resumeAt, unasked, type AnswerKey } from "@/lib/profile/questions";
import { TONES, type Tone } from "@/lib/profile/tones";
import { WriteError, writeIntro } from "@/lib/profile/write";
import { uploadFile } from "@/lib/upload-client";
import { hush, say } from "@/lib/voice";
import { readKeyboard, useKeyboard } from "@/components/board/use-keyboard";
import { useUiStore } from "@/stores/ui";
import { Left, over } from "@/components/shell/left";
import { Phrase } from "@/components/shell/phrase";
import { SECRET, type Profile } from "@/types/profile";
import { AskCard, HandCard, StartCard } from "./ask-card";
import { OnBoard } from "./on-board";
import { handOfProfile, ProfileSheet } from "./sheet";

type Mode =
  | { k: "view" }
  /** 1 問ずつ聞かれているところ */
  | { k: "ask"; i: number }
  /** 欄をひとつだけ書き直しているところ */
  | { k: "one"; i: number }
  /** AI が書いているところ */
  | { k: "write"; from: "view" | "review" }
  /** 届ききって、これでいいか聞いているところ。紙の上では、まだ書いている途中のこともある */
  | { k: "review" }
  /** 紹介文を自分で直しているところ */
  | { k: "edit"; from: "view" | "review" };

/** ログインする前に書いたものを、何も聞かずに引き継ぐ長さ (分)。それより前のものは、別の人が書いたのかもしれないので聞く */
const JUST = 60;
const TEXT_MAX = 600;

/** 自分のプロフィール帳。member が null なら、まだログインしていない人が試し書きしている */
export function MyPage({ base, member, start }: { base: Profile; member: Profile | null; start: boolean }) {
  const [p, setP] = useState<Profile>(base);
  const [mode, setMode] = useState<Mode>({ k: "view" });
  const [fresh, setFresh] = useState<AnswerKey | null>(null);
  const [intro, setIntro] = useState<{ text: string; write?: boolean | "more" }>({ text: base.text ?? "" });
  /** 書き直す前の文。newer は、戻したあとに見る「新しいほう」 */
  const [other, setOther] = useState<{ text: string; short: string | null; newer?: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  /** この端末に残っていた、ログインする前の答え */
  const [found, setFound] = useState<Draft | null>(null);
  const stuck = useStuck();
  const router = useRouter();
  const uid = member?.userId ?? null;
  const openLogin = useUiStore((s) => s.openLogin);
  const pour = useUiStore((s) => s.pour);
  const asked = useUiStore((s) => s.asked);
  const setAsked = useUiStore((s) => s.setAsked);
  const now = useRef(p);
  /** 自分のページに残してあるもの (いま送っているぶんもふくむ) */
  const kept = useRef(base);
  const seen = useRef(base);
  const stop = useRef<AbortController | null>(null);
  const introBox = useRef<HTMLElement>(null);
  const heardSecret = useRef(false);
  /** 紙に書いているあいだ true。hurry は、待たずにぜんぶ見せる */
  const pen = useRef({ on: false, hurry: false });

  const change = useCallback((patch: Partial<Profile>) => {
    now.current = { ...now.current, ...patch };
    setP(now.current);
  }, []);

  // よその画面で変わったぶんは、書いていないときだけ取りこむ
  useEffect(() => {
    if (seen.current === base) return;
    seen.current = kept.current = base;
    if (mode.k !== "view") return;
    now.current = base;
    setP(base);
    setIntro({ text: base.text ?? "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);
  useEffect(() => () => {
    hush();
    stop.current?.abort();
  }, []);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 3600);
    return () => clearTimeout(t);
  }, [note]);

  /** 書いたところを残す。会員なら自分のページへ、そうでなければこの端末へ。電波が無ければ、つながるまで終わらない */
  const keep = useCallback(async (patch: Written, msg?: string) => {
    // 届くまでは、この端末にも置いておく
    writeDraft(uid, { ...patch, ...("text" in patch && { undecided: false }) });
    if (!uid) return true;
    kept.current = { ...kept.current, ...patch };
    try {
      await saveProfile({ ...kept.current, userId: uid });
      settleDraft(uid, patch);
      if (msg) setNote(msg);
      return true;
    } catch (e) {
      console.error(e);
      setError("残せませんでした。もう一度ためしてください。");
      return false;
    }
  }, [uid]);
  /** まだ決めていない紹介文。みんなに見えるページには出さず、この端末にだけ残す */
  const hold = useCallback((t: { text?: string | null; short?: string | null }) => writeDraft(uid, { ...t, undecided: true }), [uid]);

  // 聞いている欄を、札に隠れない高さへ送る
  const goTo = useCallback((el: Element | null | undefined, rate = 0.5) => {
    if (!el) return;
    requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      const card = document.querySelector(".ask")?.getBoundingClientRect();
      const wide = matchMedia("(min-width: 900px)").matches;
      // 上の端は、名札の下。キーボードが出ているあいだは名札をしまうので、見えている窓の上
      const top = readKeyboard().height ? window.visualViewport!.pageTop - scrollY : 60;
      const bottom = card && !wide ? card.top : innerHeight - 70;
      const want = top + (bottom - top) * rate - r.height / 2;
      scrollBy({ top: r.top - Math.max(top + 4, want), behavior: "smooth" });
    });
  }, []);
  /** 紹介文のページを、上からぜんぶ見えるところへ送る */
  const showIntro = useCallback(() => {
    requestAnimationFrame(() => {
      const el = introBox.current;
      if (!el || matchMedia("(min-width: 900px)").matches) return void scrollTo({ top: 0, behavior: "smooth" });
      scrollBy({ top: el.getBoundingClientRect().top - 58, behavior: "smooth" });
    });
  }, []);
  const fieldOf = (k: string) => document.querySelector(`[data-field="${k === "hand" ? "nickname" : k}"]`);

  const ask = useCallback((i: number, ...before: string[]) => {
    setError(null);
    setMode({ k: "ask", i });
    say(...before, QUESTIONS[i].key);
    setTimeout(() => goTo(fieldOf(QUESTIONS[i].key)), 60);
  }, [goTo]);

  /** 紙に書き終わった */
  const written = useCallback(() => {
    if (!pen.current.on) return;
    pen.current.on = false;
    say("done");
    setIntro((o) => ({ text: o.text }));
  }, []);
  /** 紙を触ったら、書き終わるのを待たずに、届いているところまでぜんぶ見せる */
  const hurry = useCallback(() => {
    if (!pen.current.on || pen.current.hurry) return;
    pen.current.hurry = true;
    setIntro((o) => ({ text: o.text }));
  }, []);

  const write = useCallback(async (tone: Tone, from: "view" | "review" = "view") => {
    setError(null);
    setMode({ k: "write", from });
    const before = now.current.text ?? "", short = now.current.short ?? null;
    pen.current = { on: true, hurry: false };
    setIntro({ text: "", write: "more" });
    setTimeout(showIntro, 60);
    stop.current?.abort();
    const c = (stop.current = new AbortController());
    try {
      const out = await writeIntro(now.current, tone, tone === "plain" ? "" : before, (t) => setIntro({ text: t.text, write: pen.current.hurry ? false : "more" }), c.signal);
      change({ text: out.text, short: out.short });
      setOther(before ? { text: before, short } : null);
      setIntro({ text: out.text, write: !pen.current.hurry });
      if (pen.current.hurry) written();
      // 書き終わるのを待たずに、決めたり、書き直してもらったりできる
      setMode({ k: "review" });
      hold({ text: out.text, short: out.short });
    } catch (e) {
      if (c.signal.aborted) return;
      pen.current.on = false;
      setIntro({ text: before });
      setError(e instanceof WriteError ? e.message : "うまく書けませんでした。もう一度ためしてください。");
      setMode({ k: before ? from : "view" });
    }
  }, [change, hold, showIntro, written]);

  const stopWriting = (from: "view" | "review") => {
    stop.current?.abort();
    pen.current.on = false;
    hush();
    setIntro({ text: now.current.text ?? "" });
    setMode({ k: from });
  };
  /** 書き直す前の文と、入れかえる */
  const swap = () => {
    if (!other) return;
    pen.current.on = false;
    const old = { text: now.current.text ?? "", short: now.current.short ?? null, newer: !other.newer };
    change({ text: other.text, short: other.short });
    setIntro({ text: other.text });
    setOther(old);
    hold({ text: other.text, short: other.short });
  };

  /** 途中でやめていたら、続きの質問から。again なら、はじめから */
  const begin = useCallback((again = false) => {
    const i = again ? 0 : resumeAt(now.current);
    ask(i, "chime", ...(i ? [] : ["hello"]));
  }, [ask]);

  /** ログインする前に書いたものを、この人のページに写す */
  const adopt = useCallback((d: Draft) => {
    const { text, short, ...answers } = writtenIn(d);
    const decided: Written = d.keep && text ? { text, short } : {};
    change({ ...answers, text: text ?? now.current.text, short: text ? short : now.current.short });
    void keep({ ...answers, ...decided }, d.keep ? "プロフィールを残しました" : "さっきの答えを、このページに写しました");
    dropDraft(null);
    setFound(null);
    if (!text) return;
    setIntro({ text });
    if (d.keep) return;
    hold({ text, short });
    setMode({ k: "review" });
    setTimeout(showIntro, 60);
  }, [change, hold, keep, showIntro]);

  // 開いたとき、この端末に残っているものを拾う
  const opened = useRef(false);
  useEffect(() => {
    if (!uid || opened.current) return;
    opened.current = true;
    const mine = readDraft(uid), guest = readDraft(null), had = kept.current;
    if (mine) {
      const { text, short, ...answers } = writtenIn(mine);
      // 前に開いたとき、届かなかった答え
      const lost: Written = { ...answers, ...(text && !mine.undecided && { text, short }) };
      if (Object.keys(lost).length) {
        change(lost);
        if (lost.text) setIntro({ text: lost.text });
        void keep(lost);
      }
      // 書いてもらって、まだ決めていなかった紹介文
      if (text && mine.undecided && text !== had.text) {
        setOther(had.text ? { text: had.text, short: had.short ?? null } : null);
        change({ text, short });
        setIntro({ text });
        setMode({ k: "review" });
        setTimeout(showIntro, 60);
      }
    }
    if (!guest || (!guest.text && !answered({ ...writtenIn(guest) } as Profile))) return;
    const blank = !had.text && !answered(had) && !mine;
    if (guest.keep || (blank && Date.now() - guest.at < JUST * 60000)) adopt(guest);
    else setFound(guest);
  }, [adopt, change, keep, showIntro, uid]);

  const started = useRef(false);
  useEffect(() => {
    if (!start || started.current) return;
    started.current = true;
    begin();
  }, [start, begin]);
  useEffect(() => {
    if (!asked) return;
    setAsked(false);
    begin(!unasked(now.current));
  }, [asked, begin, setAsked]);

  // 紙に書き終わるのを見せてから、次へ進む
  const answer = (i: number, v: string | null) => {
    const q = QUESTIONS[i];
    const k = q.key as AnswerKey;
    const to = k === "nickname" ? (v ?? "") : (v ?? SECRET);
    const same = (now.current[k] ?? null) === to;
    change({ [k]: to });
    setFresh(same ? null : k);
    if (mode.k === "one") {
      setMode({ k: "view" });
      void keep({ [k]: to }, "書き直しました");
      return;
    }
    void keep({ [k]: to });
    const secret = v === null && !heardSecret.current;
    if (secret) heardSecret.current = true;
    if (i + 1 < QUESTIONS.length) setTimeout(() => ask(i + 1, ...(secret ? ["secret"] : [])), same || !v ? 160 : 520);
    else finish();
  };
  const finish = () => {
    if (!answered(now.current)) {
      setError("ひとつだけでも答えてもらえると、紹介文が書けます。");
      ask(2);
      return;
    }
    say("write");
    void write("plain");
  };

  const done = async () => {
    hush();
    if (!member) {
      writeDraft(null, { keep: true });
      openLogin("このプロフィールを、あなたの名札といっしょに残します。");
      return;
    }
    const patch = { text: now.current.text, short: now.current.short };
    pen.current.on = false;
    setOther(null);
    setMode({ k: "view" });
    setIntro({ text: patch.text ?? "" });
    if (await keep(patch, "プロフィールを残しました")) return say("chime-end");
    change(patch);
    hold(patch);
    setMode({ k: "review" });
  };

  const onPhoto = async (f: File) => {
    if (!member) return openLogin("写真をはるには、ログインが要ります。");
    setPhotoBusy(true);
    try {
      const url = await uploadFile(await toJpeg(await shrinkImage(f, 720)), "profile");
      change({ photoUrl: url });
      await keep({ photoUrl: url }, "写真をはりました");
    } catch (e) {
      console.error(e);
      setError("写真をはれませんでした。別の写真でためしてください。");
    } finally {
      setPhotoBusy(false);
    }
  };

  const toBoard = () => {
    const s = p.short || p.text?.split("。")[0];
    if (!s) return;
    pour(s);
    router.push("/");
  };

  const asking = mode.k === "ask" || mode.k === "one" ? QUESTIONS[mode.i] : null;
  // キーボードが出たら、聞いている欄を、札の上の残りに見せ直す
  const kb = useKeyboard().height;
  const field = asking?.key;
  useEffect(() => {
    if (!kb || !field) return;
    const t = setTimeout(() => goTo(fieldOf(field)), 360);
    return () => clearTimeout(t);
  }, [kb, field, goTo]);
  const askingKey = asking ? ((asking.key === "hand" ? "nickname" : asking.key) as AnswerKey) : null;
  const some = answered(p);
  const blank = mode.k === "view" && !some;
  const rest = unasked(p);

  return (
    <div className="desk-page" data-card={asking || blank ? "" : undefined}>
      <ProfileSheet
        p={p}
        asking={askingKey}
        fresh={fresh}
        introRef={introBox}
        intro={intro}
        onWritten={written}
        onHurry={mode.k === "write" || mode.k === "review" ? hurry : undefined}
        onPhoto={onPhoto}
        photoBusy={photoBusy}
        onPick={mode.k === "view" ? (k) => { setFresh(null); setMode({ k: "one", i: QUESTIONS.findIndex((q) => q.key === k) }); setTimeout(() => goTo(fieldOf(k)), 60); } : undefined}
      >
        {error && <p role="alert" className="refill-error"><Phrase text={error} /></p>}
        {mode.k === "view" && some && (
          <div className="refill-actions">
            {p.text ? (
              <button type="button" className="btn btn-dark btn-big" onClick={toBoard}>黒板にひとこと書く</button>
            ) : (
              <button type="button" className={`btn btn-big ${rest ? "btn-line" : "btn-red"}`} onClick={() => { say("write"); void write("plain"); }}>{rest ? "ここまでの答えで紹介文を書いてもらう" : "紹介文を書いてもらう"}</button>
            )}
            <div className="refill-row">
              {p.text && <button type="button" className="btn btn-line" onClick={() => void write("other")}>AI に書き直してもらう</button>}
              {p.text && <button type="button" className="btn btn-line" onClick={() => setMode({ k: "edit", from: "view" })}>自分で直す</button>}
              <button type="button" className="btn btn-line" onClick={() => { setFresh(null); setMode({ k: "one", i: 1 }); setTimeout(() => goTo(fieldOf("nickname")), 60); }}>字を変える</button>
              <button type="button" className="btn btn-line" onClick={() => begin(!p.text || !rest)}>{p.text && rest ? "続きの質問に答える" : "はじめから答える"}</button>
            </div>
            {!member && <button type="button" className="btn btn-red btn-big" onClick={() => void done()}>ログインして残す</button>}
          </div>
        )}
        {mode.k === "write" && (
          <div className="refill-actions">
            <p className="refill-lead" aria-live="polite">{intro.text ? "書いています" : "答えを読みかえしています"}</p>
            <div className="refill-row"><button type="button" className="btn btn-line" onClick={() => stopWriting(mode.from)}>やめる</button></div>
          </div>
        )}
        {mode.k === "review" && (
          <div className="refill-actions">
            <button type="button" className="btn btn-red btn-big" disabled={!p.text} onClick={() => void done()}>{member ? "これで決まり" : "ログインして残す"}</button>
            <div className="refill-row">
              {(["short", "funny", "calm", "other"] as Tone[]).map((t) => (
                <button key={t} type="button" className="btn btn-line" onClick={() => { hush(); void write(t, "review"); }}>{TONES[t].label}</button>
              ))}
              {other && <button type="button" className="btn btn-line" onClick={swap}>{other.newer ? "新しいほうの文にする" : "前の文にもどす"}</button>}
              <button type="button" className="btn btn-line" onClick={() => { hush(); setMode({ k: "edit", from: "review" }); }}>自分で直す</button>
            </div>
          </div>
        )}
        {mode.k === "edit" && (
          <EditText
            text={p.text ?? ""}
            onCancel={() => setMode({ k: mode.from })}
            onDone={(t) => {
              change({ text: t });
              setIntro({ text: t, write: true });
              if (mode.from === "view") void keep({ text: t }, "書き直しました");
              else hold({ text: t, short: now.current.short });
              setMode({ k: mode.from });
            }}
          />
        )}
        {member && mode.k === "view" && <OnBoard userId={member.userId} />}
      </ProfileSheet>

      {blank && <StartCard onStart={() => begin()} />}
      {asking && asking.key === "hand" && (
        <HandCard
          key={mode.k}
          q={asking}
          name={p.nickname || "なまえ"}
          hand={handOfProfile(p)}
          count={mode.k === "ask" ? `${mode.i + 1} / ${QUESTIONS.length}` : undefined}
          single={mode.k === "one"}
          onPick={(s) => {
            change({ hand: s });
            setFresh("nickname");
            if (mode.k === "one") {
              setMode({ k: "view" });
              void keep({ hand: s }, "字を変えました");
            } else {
              void keep({ hand: s });
              setTimeout(() => ask(2), 420);
            }
          }}
          onBack={mode.k === "ask" ? () => ask(0) : undefined}
          onClose={() => { hush(); setMode({ k: "view" }); }}
        />
      )}
      {asking && asking.key !== "hand" && (mode.k === "ask" || mode.k === "one") && (
        <AskCard
          q={asking}
          value={p[asking.key as AnswerKey] ?? ""}
          count={mode.k === "ask" ? `${mode.i + 1} / ${QUESTIONS.length}` : undefined}
          single={mode.k === "one"}
          onAnswer={(v) => answer(mode.i, v)}
          onBack={mode.k === "ask" && mode.i > 0 ? () => ask(mode.i - 1) : undefined}
          onClose={() => { hush(); setMode({ k: "view" }); }}
        />
      )}
      {!asking && !blank && (
        <div className="contextbar contextbar-page">
          {stuck ? <p role="status" className="slip bar bar-note"><Phrase text="電波がないので、まだ残せていません" /></p>
            : note ? <p role="status" className="slip bar bar-note"><Phrase text={note} /></p>
              : found && mode.k === "view" ? (
                <div className="slip bar bar-tall">
                  <span><Phrase text="ログインする前に|答えたぶんが|あります" /></span>
                  <button type="button" className="btn btn-quiet" onClick={() => { dropDraft(null); setFound(null); }}>捨てる</button>
                  <button type="button" className="btn btn-red" onClick={() => adopt({ ...found, keep: false })}>ここに写す</button>
                </div>
              ) : mode.k === "view" && some && rest > 0 && !p.text && (
                <div className="slip bar">
                  <span>あと{rest}問です</span>
                  <button type="button" className="btn btn-red" onClick={() => begin()}>続きから答える</button>
                </div>
              )}
        </div>
      )}
    </div>
  );
}

function EditText({ text, onDone, onCancel }: { text: string; onDone: (t: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(text);
  const form = useRef<HTMLFormElement>(null);
  const t = v.replace(/\s*\n\s*/g, "\n").trim();
  const ok = !!t && !over(t, TEXT_MAX);
  // 「これに直す」が下タブに隠れないところまで送る
  useEffect(() => {
    // 新しい Chrome は Promise を返すので、そのまま返してはいけない
    void form.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  return (
    <form ref={form} className="refill-actions refill-form" onSubmit={(e) => { e.preventDefault(); if (ok) onDone(t); }}>
      <textarea className="refill-edit" value={v} rows={7} aria-label="紹介文" onChange={(e) => setV(e.target.value)} />
      <Left text={t} max={TEXT_MAX} />
      <div className="refill-row">
        <button type="button" className="btn btn-quiet" onClick={onCancel}>やめる</button>
        <button type="submit" className="btn btn-red" disabled={!ok}>これに直す</button>
      </div>
    </form>
  );
}
