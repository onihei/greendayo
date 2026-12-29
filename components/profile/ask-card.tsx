"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Ink } from "@/components/ink/ink";
import { useKeyboard } from "@/components/board/use-keyboard";
import { ANSWER_MAX, NAME_MAX, type Question } from "@/lib/profile/questions";
import { useTalking } from "@/lib/voice";
import { useUiStore } from "@/stores/ui";
import { SECRET } from "@/types/profile";
import { Left, over } from "@/components/shell/left";
import { Phrase } from "@/components/shell/phrase";
import { PaSpeaker } from "./prints";

/** 1 つだけ選ぶ候補は、押してからこの秒で次へ進む。もう一度押すか、書きはじめれば止まる */
const AUTO = 0.4;

/** 放送室からの質問 1 つ。答えの入力と、押すだけの候補 */
export function AskCard({ q, value, count, onAnswer, onBack, onClose, single }: {
  q: Question;
  value: string;
  count?: string;
  /** null は「ひみつ」 */
  onAnswer: (v: string | null) => void;
  onBack?: () => void;
  onClose: () => void;
  single?: boolean;
}) {
  const [v, setV] = useState(value === SECRET ? "" : value);
  const auto = useRef<ReturnType<typeof setTimeout>>(undefined);
  const input = useRef<HTMLInputElement>(null);
  const kb = useKeyboard();
  const talking = useTalking();
  const max = q.key === "nickname" ? NAME_MAX : ANSWER_MAX;
  const parts = v.split("、").filter(Boolean);

  useEffect(() => {
    setV(value === SECRET ? "" : value);
    // 指の端末では、候補が隠れないように、キーボードは自分で開くまで待つ
    if (matchMedia("(hover: hover) and (pointer: fine)").matches) input.current?.focus({ preventScroll: true });
    return () => clearTimeout(auto.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.key]);

  const pick = (c: string) => {
    if (!q.many) {
      clearTimeout(auto.current);
      setV(v === c ? "" : c);
      if (v !== c) auto.current = setTimeout(() => { input.current?.blur(); onAnswer(c); }, AUTO * 1000);
      return;
    }
    const next = parts.includes(c) ? parts.filter((x) => x !== c) : [...parts, c];
    setV(next.join("、"));
  };
  const text = v.replace(/\s+/g, " ").trim();
  const send = () => {
    clearTimeout(auto.current);
    if (over(text, max)) return;
    if (!text) return q.key === "nickname" ? input.current?.focus() : onAnswer(null);
    input.current?.blur();
    onAnswer(text);
  };

  return (
    <section className="ask slip" data-kb={kb.height ? "" : undefined} aria-label="放送室からの質問">
      <div className="ask-head">
        <PaSpeaker talking={talking} />
        <p className="ask-text" aria-live="polite"><Phrase text={q.ask} /></p>
        <button type="button" className="ask-close" onClick={onClose} aria-label={single ? "やめる" : "アンケートをやめる"}>
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" /></svg>
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input
          ref={input}
          className="ask-input"
          value={v}
          placeholder={q.hint}
          aria-label={q.label}
          enterKeyHint={single ? "done" : "next"}
          autoComplete="off"
          onChange={(e) => { clearTimeout(auto.current); setV(e.target.value); }}
        />
        <Left text={text} max={max} />
        {q.chips && (
          <div className="chips" role="group" aria-label={q.many ? "候補。いくつでも選べます" : "候補"}>
            {q.many && <span className="chips-many">いくつでも</span>}
            {q.chips.map((c) => {
              const on = q.many ? parts.includes(c) : v === c;
              return <button key={c} type="button" className="chip" aria-pressed={on} onClick={() => pick(c)}>{c}</button>;
            })}
          </div>
        )}
        <div className="ask-foot">
          {onBack ? <button type="button" className="btn btn-quiet" onClick={onBack}>もどる</button> : <span />}
          <span className="ask-count">{count}</span>
          {q.key !== "nickname" && <button type="button" className="btn btn-line" aria-pressed={value === SECRET && !text} onClick={() => { clearTimeout(auto.current); onAnswer(null); }}>ひみつ</button>}
          <button type="submit" className="btn btn-red" disabled={!text || over(text, max)}>{single ? "書き直す" : "書く"}</button>
        </div>
      </form>
    </section>
  );
}

/** どの字で書くかを選ぶ。名前を 6 とおりの字で見せる */
export function HandCard({ q, name, hand, count, onPick, onBack, onClose, single }: {
  q: Question; name: string; hand: number; count?: string; onPick: (seed: number) => void; onBack?: () => void; onClose: () => void; single?: boolean;
}) {
  const [turn, setTurn] = useState(0);
  const talking = useTalking();
  const [first] = useState(hand);
  const [sel, setSel] = useState(hand);
  // 5 つの型 (種を 5 で割った余り) が 1 つずつ入るように選ぶ
  const list = useMemo(() => {
    const base = Math.floor(first / 5) * 5;
    const all = [0, 1, 2, 3, 4].map((k) => base + turn * 35 + 5 * (k + 1) * (turn + 1) + k);
    return turn === 0 ? [first, ...all.filter((s) => s % 5 !== first % 5)].slice(0, 6) : all;
  }, [first, turn]);
  return (
    <section className="ask slip" aria-label="字をえらぶ">
      <div className="ask-head">
        <PaSpeaker talking={talking} />
        <p className="ask-text" aria-live="polite"><Phrase text={single ? "どの字に|しますか。" : q.ask} /></p>
        <button type="button" className="ask-close" onClick={onClose} aria-label="やめる">
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" /></svg>
        </button>
      </div>
      <div className="hands" role="radiogroup" aria-label="字">
        {list.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={sel === s} className="hand-pick" onClick={() => setSel(s)}>
            <Ink text={name} hand={s} size={27} fit={10} line={36} salt="pick" align="center" />
          </button>
        ))}
        <button type="button" className="hand-pick hand-more" onClick={() => setTurn((t) => t + 1)}>ほかの字</button>
      </div>
      <div className="ask-foot">
        {onBack ? <button type="button" className="btn btn-quiet" onClick={onBack}>もどる</button> : <span />}
        <span className="ask-count">{count}</span>
        <button type="button" className="btn btn-red" onClick={() => onPick(sel)}>{single ? "この字にする" : "この字で書く"}</button>
      </div>
    </section>
  );
}

/** はじめる前の札。ここから、同じ場所で質問がはじまる */
export function StartCard({ onStart }: { onStart: () => void }) {
  const sound = useUiStore((s) => s.sound);
  const setSound = useUiStore((s) => s.setSound);
  return (
    <section className="ask slip" aria-label="放送室のアンケート">
      <div className="ask-head">
        <PaSpeaker talking={false} />
        <p className="ask-text"><Phrase text="放送室です。|10の質問に|答えると、|AI が|あなたの|紹介文を|書きます。" /></p>
        <span />
      </div>
      <button type="button" className="btn btn-red btn-big ask-start" onClick={onStart}>アンケートをはじめる</button>
      <button type="button" role="switch" aria-checked={sound} className="switch" onClick={() => setSound(!sound)}>
        <i aria-hidden />
        <span>質問を声で聞く</span>
      </button>
    </section>
  );
}
