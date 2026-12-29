"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Ink } from "@/components/ink/ink";
import { useKeyboard } from "@/components/board/use-keyboard";
import { handSeed } from "@/lib/board/hand";
import { pensOf } from "@/lib/ink/pen";
import { deleteSession, seeSession } from "@/lib/firestore/sessions";
import { useProfile } from "@/lib/hooks/use-profile";
import { useTalks } from "@/lib/hooks/use-talks";
import { draftLetter, letterTo } from "@/lib/letter-box";
import { linkLabel, splitLinks } from "@/lib/letters";
import { useStuck } from "@/lib/pending";
import { sendTalk } from "@/lib/talk-use-case";
import type { Profile } from "@/types/profile";
import { TALK_MAX, type Talk } from "@/types/talk";
import { Left, over } from "@/components/shell/left";
import { Phrase } from "@/components/shell/phrase";
import { Face } from "./letters";

const PAGE = 40;
const LINE = 34;
/** 罫線は行の下 1.2px。字は、そこから 3px 上に座る */
const SIT = 4.2;
/** この分より間があいたら、時刻を書き直す */
const GAP = 15;
const DAY = ["日", "月", "火", "水", "木", "金", "土"];
const dayOf = (d: Date) => `${d.getMonth() + 1}月${d.getDate()}日（${DAY[d.getDay()]}）`;
const timeOf = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;

/**
 * 二人の手紙のノート。sessionId が無ければ、はじめての一通を書くところ。
 * first は、はじめての一通を出したが、まだサーバに届いていないノートの id
 */
export function Notebook({ sessionId, first, me, to, members }: { sessionId: string | null; first: string | null; me: Profile; to: string; members: string[] }) {
  const mine = me.userId;
  const [count, setCount] = useState(PAGE);
  const { talks: arrived, ready } = useTalks(sessionId, count);
  const { profile: you, ready: known } = useProfile(to);
  const [text, setText] = useState(() => letterTo(mine, to).text);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<"" | "ask" | "going">("");
  const stuck = useStuck();
  const router = useRouter();
  const end = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const kb = useKeyboard();

  // はじめての一通は、ノートができるまでサーバから読めない。そのあいだは、出したものをそのまま見せる
  const [opened, setOpened] = useState<Talk | null>(null);
  useEffect(() => {
    const g = first && letterTo(mine, to).going.find((x) => x.session === first);
    if (g) setOpened((o) => (o?.id === g.id ? o : { id: g.id, content: g.text, sender: mine, createdAt: new Date(), pending: true }));
  }, [first, mine, to]);
  const talks = useMemo(() => (arrived.length || !opened ? arrived : [opened]), [arrived, opened]);

  // 前に開いたとき、電波が無くて届かなかったものは、書きかけに戻す
  const looked = useRef(false);
  useEffect(() => {
    if (!ready || looked.current) return;
    looked.current = true;
    const lost = letterTo(mine, to).going.filter((g) => (g.session ? g.session !== first && g.session !== sessionId : !arrived.some((t) => t.id === g.id)));
    if (!lost.length) return;
    setText((t) => {
      const all = [...lost.map((g) => g.text), t].filter(Boolean).join("\n");
      draftLetter(mine, to, all, lost.map((g) => g.id));
      return all;
    });
    setError("電波がなくて、|この手紙は出せていません。|もう一度「出す」を|押してください。");
  }, [arrived, first, mine, ready, sessionId, to]);

  // 開いたあとに届いた手紙だけ、1 画ずつ書いて見せる
  const old = useRef<Set<string> | null>(null);
  if (ready && old.current === null) old.current = new Set(talks.map((t) => t.id));
  const top = useRef(0);

  // 開いたらいちばん下を見せる。前のページを足したときは、見ている所を動かさない
  const last = talks[talks.length - 1]?.id;
  const shown = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!ready || !last) return;
    const start = shown.current === null;
    if (shown.current !== last) {
      shown.current = last;
      const go = () => scrollTo({ top: document.documentElement.scrollHeight, behavior: start ? "instant" : "smooth" });
      go();
      // 字の高さは、描いてから決まる
      const t = setTimeout(go, start ? 60 : 30);
      return () => clearTimeout(t);
    }
    if (top.current) {
      const was = top.current;
      top.current = 0;
      requestAnimationFrame(() => scrollBy({ top: document.documentElement.scrollHeight - was, behavior: "instant" }));
    }
  }, [last, ready, talks.length]);
  useEffect(() => {
    if (kb.height) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [kb.height]);

  // 見ているあいだに届いたものは、読んだことにする
  useEffect(() => {
    if (!sessionId || !last) return;
    const see = () => {
      if (document.visibilityState === "visible") void seeSession(sessionId, mine).catch(() => {});
    };
    see();
    document.addEventListener("visibilitychange", see);
    return () => document.removeEventListener("visibilitychange", see);
  }, [sessionId, last, mine]);

  useLayoutEffect(() => {
    const a = area.current;
    if (!a) return;
    a.style.height = "0";
    a.style.height = `${Math.min(140, a.scrollHeight)}px`;
  }, [text]);

  const write = (t: string) => {
    setText(t);
    draftLetter(mine, to, t);
  };
  const waiting = !sessionId && !!first;
  const send = () => {
    const t = text.replace(/[ \t]+\n/g, "\n").trim();
    if (!t || waiting || over(t, TALK_MAX)) return;
    setError(null);
    setText("");
    sendTalk({ sessionId, me: mine, to, text: t }).catch((e) => {
      console.error(e);
      // 断られたら、書いたものを返す
      const all = [t, letterTo(mine, to).text].filter(Boolean).join("\n");
      write(all);
      setOpened(null);
      setError("届けられませんでした。|もう一度|ためしてください。");
    });
  };
  const drop = async () => {
    if (!sessionId) return;
    setAsking("going");
    try {
      await deleteSession(sessionId);
      router.replace("/messenger");
    } catch (e) {
      console.error(e);
      setAsking("");
      setError("捨てられませんでした。|もう一度|ためしてください。");
    }
  };

  const groups = useMemo(() => group(talks), [talks]);
  const name = you?.nickname ?? (known ? "いなくなった人" : "");
  const gone = known && !you;
  const pens = pensOf({ id: mine, hand: me.hand ?? handSeed(mine) }, { id: to, hand: you?.hand ?? handSeed(to) });

  return (
    <div className="notebook-wrap">
      <article className="notebook" aria-label={`${name}さんとの手紙`}>
        <header className="notebook-head">
          <Link href="/messenger" className="notebook-back" aria-label="手紙の一覧へ">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </Link>
          <Link href={`/profile/${to}`} className="notebook-who">
            <Face p={you} />
            <span><Ink text={name || " "} hand={you?.hand ?? handSeed(to)} color={pens[to]} size={26} fit={17} line={36} salt="name" /></span>
          </Link>
          {sessionId && (
            <button type="button" className="notebook-menu" onClick={() => setAsking((v) => (v ? "" : "ask"))} aria-expanded={!!asking} aria-label="この手紙を捨てる">
              <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden><path d="M4 7h16M9 7V4.500h6V7M6.500 7l1 13h9l1-13M10 11v5.500M14 11v5.500" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          )}
        </header>
        {asking && (
          <div className="notebook-ask" role="alertdialog" aria-label="手紙を捨てる">
            <p><Phrase text={asking === "going" && stuck ? "電波がないので、まだ捨てられていません。つながると捨てます。" : "二人が書いた手紙が、相手のところからも消えます。もとには戻せません。"} /></p>
            <div className="refill-row">
              <button type="button" className="btn btn-line" disabled={asking === "going"} onClick={() => setAsking("")}>やめる</button>
              <button type="button" className="btn btn-red" disabled={asking === "going"} onClick={() => void drop()}>{asking === "going" ? "捨てています" : "手紙を捨てる"}</button>
            </div>
          </div>
        )}
        <div className="notebook-page" role="log" aria-live="polite">
          {talks.length >= count && (
            <button type="button" className="notebook-more" onClick={() => { top.current = document.documentElement.scrollHeight; setCount((c) => c + PAGE); }}>前のページを見る</button>
          )}
          {ready && !talks.length && <p className="notebook-first"><Phrase text={gone ? "この人のページは、もうありません。" : `${name}さんへの、はじめての手紙です。`} /></p>}
          {groups.map((g) => (
            <section key={g.list[0].id} className="entry" data-mine={g.sender === mine || undefined}>
              {g.day && <p className="entry-day">{g.day}</p>}
              <p className="entry-head"><span className="sr-only">{g.sender === mine ? "自分" : name}</span>{g.time}</p>
              {g.list.map((t) => (
                <Entry key={t.id} t={t} p={t.sender === mine ? me : you} mine={t.sender === mine} pen={pens[t.sender]} fresh={!!old.current && !old.current.has(t.id)} late={t.pending && stuck} />
              ))}
            </section>
          ))}
          <div ref={end} className="notebook-end" />
        </div>
      </article>

      {!gone && members.includes(mine) && (
        <form
          className="slip writer"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {error ? <p role="alert" className="writer-error"><Phrase text={error} /></p>
            : stuck && talks.some((t) => t.pending) && <p role="status" className="writer-error"><Phrase text="電波がないので、|まだ届いていません。|つながると届きます。" /></p>}
          <textarea
            ref={area}
            value={text}
            rows={1}
            placeholder={sessionId || waiting ? "つづきを書く" : "はじめての手紙を書く"}
            aria-label={`${name}さんへの手紙`}
            onChange={(e) => { setError(null); write(e.target.value); }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <Left text={text} max={TALK_MAX} />
          <button type="submit" className="btn btn-red" disabled={!text.trim() || waiting || over(text, TALK_MAX)}>出す</button>
        </form>
      )}
    </div>
  );
}

type Group = { sender: string; time: string; day: string | null; list: Talk[] };
/** 同じ人が続けて書いたものをまとめる。日が変わったら日付を入れる */
function group(talks: Talk[]): Group[] {
  const out: Group[] = [];
  let before: Talk | null = null;
  for (const t of talks) {
    const day = !before || before.createdAt.toDateString() !== t.createdAt.toDateString() ? dayOf(t.createdAt) : null;
    const near = before && t.createdAt.getTime() - before.createdAt.getTime() < GAP * 60000;
    const g = out[out.length - 1];
    if (g && !day && near && g.sender === t.sender) g.list.push(t);
    else out.push({ sender: t.sender, time: timeOf(t.createdAt), day, list: [t] });
    before = t;
  }
  return out;
}

function Entry({ t, p, mine, pen, fresh, late }: { t: Talk; p: Profile | null; mine: boolean; pen?: string; fresh: boolean; late: boolean }) {
  const { text, links } = splitLinks(t.content);
  const [write] = useState(fresh);
  return (
    <div className="entry-body" data-late={late || undefined}>
      {text && <Ink text={text} hand={p?.hand ?? handSeed(t.sender)} color={pen} size={21} line={LINE} sit={SIT} salt={t.id} align={mine ? "right" : "left"} even write={write} />}
      {links.map((u) => (
        <a key={u} href={u} target="_blank" rel="noopener noreferrer nofollow" className="tape-link">{linkLabel(u)}</a>
      ))}
      {late && <p className="entry-late">まだ届いていません</p>}
    </div>
  );
}
