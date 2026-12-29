"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import clsx from "clsx";
import { CHALKS, articleLabel, type ChalkColor } from "@/types/article";
import { splitChars } from "@/lib/board/layout";
import { SIDES, type Side } from "@/types/board";
import type { BoardEngine } from "@/lib/board/engine/engine";
import type { SlotId } from "@/lib/board/engine/tray";
import { BOARD, CHALK, TOUCH } from "@/lib/board/tuning";
import { ago } from "@/lib/ago";
import { Phrase } from "@/components/shell/phrase";
import { lengthOf, useBoard, type Pen, type Typing } from "./use-board";
import { useKeyboard } from "./use-keyboard";

const CHALK_NAME: Record<ChalkColor, string> = { white: "白", yellow: "黄色", pink: "赤", blue: "青", green: "緑" };
const CHALK_CSS: Record<ChalkColor, string> = { white: "#f7f4ea", yellow: "#f4d04e", pink: "#f08a93", blue: "#86bfe8", green: "#a9dc86" };
const SIDE_NAME: Record<Side, string> = { left: "左", top: "上", right: "右", bottom: "下" };
const SIZES: { px: number; name: string }[] = [
  { px: CHALK.sizes[0], name: "小さい字" },
  { px: CHALK.sizes[1], name: "ふつうの字" },
  { px: CHALK.sizes[2], name: "大きい字" },
];
const SLOTS: SlotId[] = [...CHALKS, "eraser", "photo"];
/** 残りがこの字数を切ったら知らせる */
const FEW = 20;
/** 開いてから、はじめて来た人に声をかけるまでの秒 */
const HELLO = 1.4;
/** 空きが無くて声をかけられないときに、代わりの案内を出しておく秒 */
const HINT = 5;
/** キーボードが出て、見えている高さ (px) がこれより低いとき (横向きの電話) は、道具を上の 1 列にまとめる */
const FLAT = 230;
/** これより低ければ、色や大きさもしまって、終わりのボタンのあいだに 1 行だけ見せる */
const STRIP = 130;
/** 書き直しはじめに、字を動かせることを知らせておく秒 */
const MOVABLE = 5;
const HINTED = "susipero:hinted";

/** 入力欄の raw で、k 番目の字の手前は何文字目か */
function unitsAt(raw: string, k: number): number {
  let u = Math.min(raw.length, splitChars(raw).slice(0, k).join("").length);
  while (u < raw.length && splitChars(raw.slice(0, u)).length < k) u++;
  return u;
}

export function BoardStage({ active }: { active: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const handles = useRef<Partial<Record<Side, HTMLButtonElement | null>>>({});
  const pickedId = useRef<string | null>(null);
  const wholeBtn = useRef<HTMLButtonElement>(null);
  /** 下の帯が出ているあいだは、重なる取っ手をしまう */
  const barOn = useRef(false);
  /** 吹き出しを、キーボードから開いた */
  const byKey = useRef(false);
  const composing = useRef<Typing>(null);
  const drag = useRef<{ side: Side; id: number; x: number; y: number; t: number; moved: boolean } | null>(null);
  const kb = useKeyboard();

  const place = useCallback((E: BoardEngine) => {
    const c = E.cam;
    for (const p of E.pulls()) {
      const { side } = p, el = handles.current[side];
      if (!el) continue;
      const on = p.on && !(side === "bottom" && barOn.current);
      // 枠が画面の端にかかっていても、指で押せる所に残す
      const x = Math.min(c.vw - 15, Math.max(15, p.x)), y = Math.min(c.vh - c.inset.bottom - 6, p.y);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      el.style.setProperty("--low", `${p.low.toFixed(1)}px`);
      el.toggleAttribute("data-off", !on);
      el.tabIndex = on ? 0 : -1;
      // 端まで来た人と、引いている人にだけ、言葉を見せる
      const by = E.stretching?.side === side ? E.stretching.by : null;
      el.toggleAttribute("data-near", by !== null || E.atEnd(side));
      const word = el.querySelector("span")!, text = by === null ? "広げる" : by ? `＋${lengthOf(by)}` : "もっと引く";
      if (word.textContent !== text) word.textContent = text;
    }
    wholeBtn.current?.toggleAttribute("data-off", E.whole);
    const q = bubble.current;
    if (q && pickedId.current) {
      const s = E.screenBox(pickedId.current);
      if (s) {
        const w = q.offsetWidth, h = q.offsetHeight;
        const x = Math.min(c.vw - w / 2 - 10, Math.max(w / 2 + 10, s.x + s.w / 2));
        const above = s.y - h - 18 > c.inset.top;
        const y = above ? s.y - 14 - h : Math.min(c.vh - c.inset.bottom - h - 8, s.y + s.h + 16);
        q.style.transform = `translate(${x.toFixed(1)}px, ${Math.max(c.inset.top, y).toFixed(1)}px) translateX(-50%)`;
        q.style.visibility = "visible";
      } else q.style.visibility = "hidden";
    }
    const a = area.current, tb = E.textBox;
    if (a && tb) {
      const [x, y] = c.toScreen(tb.x, tb.y);
      a.style.transform = `translate(${Math.max(4, Math.min(c.vw - 40, x)).toFixed(1)}px, ${Math.max(4, Math.min(c.vh * 0.6, y + tb.h * c.scale - 20)).toFixed(1)}px)`;
    }
  }, []);

  const pen = useCallback<Pen>((p) => {
    const a = area.current;
    if (!a) return;
    if (!p) {
      a.blur();
      return;
    }
    if (p.text !== undefined) {
      a.value = p.text;
      composing.current = null;
    }
    a.focus({ preventScroll: true });
    if (p.at === undefined) return;
    const u = unitsAt(a.value, p.at);
    a.setSelectionRange(u, u);
  }, []);

  const B = useBoard(canvas, active, place, pen);
  const { engine, tool, writing, picked } = B;
  pickedId.current = picked?.id ?? null;

  useLayoutEffect(() => {
    if (engine.current) place(engine.current);
  }, [picked, writing, active, engine, place, B.toast, B.waiting, B.placing, tool]);

  // 看板と粉受け、字を打つあいだはキーボードにも、隠れない所を使う
  const kbNow = useRef(kb);
  const makeRoom = useCallback(() => {
    const E = engine.current, t = tray.current, k = kbNow.current;
    if (!E || !t) return;
    const covered = k.height > 0 ? Math.max(0, (stage.current?.getBoundingClientRect().bottom ?? 0) - k.bottom) : 0;
    // iPhone は、キーボードを出すと見える窓ごと下へずれることがある
    const strip = k.height > 0 && k.bottom - k.top < STRIP;
    E.setInset({ top: (strip ? 0 : 58) + (k.height > 0 ? k.top : 0), bottom: Math.max(t.offsetHeight, covered), left: strip ? 84 : 0, right: strip ? 104 : 0 });
  }, [engine]);
  useEffect(() => {
    kbNow.current = kb;
    makeRoom();
  }, [kb, makeRoom]);

  // 粉受けの絵を、ボタンの場所に合わせる
  useEffect(() => {
    const t = tray.current, s = stage.current;
    if (!t || !s) return;
    const sync = () => {
      const E = engine.current;
      if (!E || !t.offsetWidth) return;
      const slots = [...t.querySelectorAll<HTMLElement>("[data-slot]")].map((el) => {
        const r = el.getBoundingClientRect(), o = s.getBoundingClientRect();
        return { id: el.dataset.slot as SlotId, x: r.left - o.left + r.width / 2 };
      });
      E.setTray({ y: t.offsetTop, h: t.offsetHeight, slots });
      makeRoom();
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(t);
    ro.observe(s);
    return () => ro.disconnect();
  }, [engine, makeRoom]);

  const hold = (id: SlotId) => {
    if (id === "photo") {
      if (B.canPaste()) file.current?.click();
      return;
    }
    const same = tool.kind === "chalk" ? tool.color === id : tool.kind === id;
    if (id === "eraser") B.setTool(same ? { kind: "hand" } : { kind: "eraser" });
    else if (same && !writing) B.setTool({ kind: "hand" });
    else B.setTool({ kind: "chalk", color: id });
    if (writing && id !== "eraser") pen({});
  };
  /** 字の道具を押しても、キーボードを閉じない。iPhone は mousedown を止めないと閉じる */
  const keep = { onPointerDown: (e: { preventDefault(): void }) => e.preventDefault(), onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() };
  const still = (f: () => void) => () => {
    f();
    if (writing) pen({});
  };

  const onType = () => {
    const a = area.current;
    if (a) B.type(a.value, composing.current, a.selectionEnd);
  };

  const nudge = (side: Side) => {
    void engine.current?.extendOne(side).then((to) => B.extended(side, to));
  };

  // はじめて来た人にだけ、どこにでも書けることを、空いた所にチョークで書いて見せる
  const [hint, setHint] = useState(false);
  const ready = B.articles !== null;
  useEffect(() => {
    if (!ready || !active) return;
    let t = 0;
    const hello = () => {
      try {
        if (localStorage.getItem(HINTED)) return;
        // 電波が遅くて、書かれている字の大きさがまだわからない
        if (engine.current?.settled === false) {
          t = window.setTimeout(hello, 300);
          return;
        }
        localStorage.setItem(HINTED, "1");
      } catch {
        return;
      }
      if (engine.current?.invite() !== false) return;
      setHint(true);
      t = window.setTimeout(() => setHint(false), HINT * 1000);
    };
    t = window.setTimeout(hello, HELLO * 1000);
    return () => clearTimeout(t);
  }, [ready, active, engine]);

  // 書きかけのまま別のタブへ行って戻ってきたら、続きを書けるようにする
  useEffect(() => {
    if (active && writing) pen({ text: writing.text, at: writing.caret });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => {
    if (picked && byKey.current) bubble.current?.querySelector<HTMLElement>(".btn-red")?.focus();
    byKey.current = false;
  }, [picked]);

  const [movable, setMovable] = useState(false);
  const mending = !!writing?.of;
  useEffect(() => {
    setMovable(mending);
    if (!mending) return;
    const t = setTimeout(() => setMovable(false), MOVABLE * 1000);
    return () => clearTimeout(t);
  }, [mending]);

  /** 画面のキーボードで書いている。せまいので、終わりのボタンは上へ、字の道具だけをキーボードの上へ置く */
  const thumb = !!writing && kb.height > 0;
  const flat = thumb && kb.bottom - kb.top < FLAT;
  const strip = thumb && kb.bottom - kb.top < STRIP;
  /** いま手にしているもの。そのあいだは、道具の帯を出したままにする */
  const mode = writing ? "write" : B.placing ? "place" : tool.kind !== "hand" ? tool.kind : null;
  const left = writing ? CHALK.maxChars - splitChars(writing.text).length : CHALK.maxChars;
  const say = sayOf();
  barOn.current = mode !== null || say !== null;

  /** 道具の帯の上に出す、ひとこと。手ぶらのときは、これだけが帯になる */
  function sayOf(): Say | null {
    const t = B.toast;
    if (t) {
      return {
        key: String(t.key), text: t.text, bad: t.bad,
        acts: [
          ...(t.undo ? [{ text: t.all ? "ぜんぶもどす" : "もどす", look: "btn-line", run: t.undo }] : []),
          ...(t.more ? [{ text: t.more.text, look: "btn-dark", run: t.more.run }] : []),
        ],
      };
    }
    if (writing) {
      const text = [left <= FEW && `残り ${left} 字`, B.crowded && "ほかの字に重なっています"].filter(Boolean).join("。") || (movable ? "字を引くと、動かせます" : "");
      return text ? { key: "write", text } : null;
    }
    // 吹き出しを開いているあいだは、下に隠れないように引っこめる
    if (B.placing || B.picked) return null;
    const w = B.waiting;
    if (w) {
      return {
        key: "wait", text: w.text,
        acts: [...(w.back ? [{ text: w.back.text, look: "btn-line", run: w.back.run }] : []), ...(w.send ? [{ text: w.send, look: "btn-red", run: B.keepWaiting }] : [])],
      };
    }
    return hint ? { key: "hint", text: "どれかを消すか、黒板を広げると書けます" } : null;
  }

  const stop = <button type="button" className={clsx("btn", thumb ? "btn-line" : "btn-quiet")} onClick={B.cancel}>やめる</button>;
  const done = <button type="button" className="btn btn-red" onClick={B.finish}>書きおわる</button>;
  const sizes = <Sizes size={B.size} set={(n) => still(() => B.setSize(n))()} />;
  const colors = <Colors now={tool.kind === "chalk" ? tool.color : "white"} set={(c) => still(() => B.setTool({ kind: "chalk", color: c }))()} />;

  return (
    <div ref={stage} className="stage" data-active={active || undefined} data-keyboard={kb.height > 0 || undefined}>
      <h1 className="sr-only">すしぺろの黒板 — どこにでも書けて、だれでも消せる掲示板</h1>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none select-none outline-none" tabIndex={0} aria-label="黒板。Enter で書きはじめ、矢印キーで動かし、プラスとマイナスで拡大します" onPointerDown={() => setHint(false)} />

      {SIDES.map((side) => (
        <button
          key={side}
          ref={(el) => { handles.current[side] = el; }}
          type="button"
          className="grip"
          data-side={side}
          data-off=""
          aria-label={`黒板を${SIDE_NAME[side]}へ広げる`}
          title={`黒板を${SIDE_NAME[side]}へ広げる`}
          onPointerEnter={() => engine.current?.touchPull(side)}
          onPointerLeave={() => engine.current?.touchPull(null)}
          onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) engine.current?.touchPull(side); }}
          onBlur={() => engine.current?.touchPull(null)}
          onPointerDown={(e) => {
            if (e.button) return;
            const o = stage.current!.getBoundingClientRect();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { side, id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, moved: false };
            B.unpick();
            setHint(false);
            engine.current?.beginExtend(side, e.clientX - o.left, e.clientY - o.top);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            const o = stage.current!.getBoundingClientRect();
            if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TOUCH.slopFinger) d.moved = true;
            engine.current?.moveExtend(e.clientX - o.left, e.clientY - o.top);
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            if (!d) return;
            drag.current = null;
            // 引かずに押しただけなら、決まった幅を広げる
            if (!d.moved && e.timeStamp - d.t < BOARD.hold * 1000) nudge(side);
            else void engine.current?.endExtend().then((to) => B.extended(side, to));
          }}
          onPointerCancel={() => {
            if (!drag.current) return;
            drag.current = null;
            void engine.current?.endExtend().then((to) => B.extended(side, to));
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              nudge(side);
            }
          }}
        >
          <span>広げる</span>
        </button>
      ))}

      {picked && (
        <div
          ref={bubble}
          className="slip pop picked absolute left-0 top-0 z-20"
          style={{ visibility: "hidden" }}
          role="dialog"
          aria-label="この書きこみ"
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            B.unpick();
            canvas.current?.focus({ preventScroll: true });
          }}
        >
          <div className="flex items-baseline gap-2 px-3 pt-2 text-[14px] leading-tight">
            {B.draft ? <b className="font-klee text-[16px] font-semibold">まだ自分にしか見えません</b> : (
              <>
                <Link href={`/profile/${picked.createdBy}`} className="font-klee text-[16px] font-semibold underline decoration-[#23473b]/30 underline-offset-4">
                  {picked.signature || "名無し"}
                </Link>
                <span className="text-[12px] text-ink/60">{ago(picked.createdAt)}</span>
              </>
            )}
          </div>
          <div className="flex justify-between gap-3 p-2">
            <button type="button" className="btn btn-quiet" onClick={() => B.unpick()}>閉じる</button>
            {B.mendable && <button type="button" className="btn btn-line" onClick={() => B.edit(picked)}>直す</button>}
            <button type="button" className="btn btn-red" onClick={() => B.remove(picked)}>{picked.kind === "photo" ? "剥がす" : "消す"}</button>
          </div>
        </div>
      )}

      <textarea
        ref={area}
        className="typing"
        rows={1}
        wrap="off"
        maxLength={CHALK.maxChars * 2}
        tabIndex={writing ? 0 : -1}
        aria-label="黒板に書く文章"
        aria-hidden={!writing}
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        onInput={onType}
        onSelect={() => { if (writing && !composing.current) onType(); }}
        onCompositionStart={(e) => { composing.current = { at: e.currentTarget.selectionStart, len: 0 }; }}
        onCompositionUpdate={(e) => { if (composing.current) composing.current.len = e.data.length; }}
        onCompositionEnd={() => { composing.current = null; onType(); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
            // 入力欄は見えないので、板の上の行で上下に動かす
            e.preventDefault();
            const up = e.key === "ArrowUp";
            pen({ at: engine.current?.gapBeside(up ? -1 : 1) ?? (up ? 0 : CHALK.maxChars) });
            return;
          }
          const done = e.key === "Enter" && (e.metaKey || e.ctrlKey);
          if (e.key !== "Escape" && !done) return;
          e.preventDefault();
          if (done) B.finish();
          else B.cancel();
          canvas.current?.focus({ preventScroll: true });
        }}
      />

      {thumb && (
        <div className="typebar" style={{ top: `${kb.top}px` }} {...keep}>
          {stop}
          {flat && !strip && <div className="slip bar">{sizes}{colors}</div>}
          {done}
        </div>
      )}

      <div className="contextbar" data-thumb={thumb || undefined} style={thumb ? { top: `${kb.bottom}px` } : undefined} aria-live="polite">
        {say && !strip && (
          <div key={say.key} className={clsx("slip", mode ? "bar note" : "bar", (say.acts?.length ?? 0) > 1 && "bar-tall", say.bad && "text-red-ink")} {...(writing ? keep : {})}>
            <span><Phrase text={say.text} /></span>
            {say.acts?.map((a) => <button key={a.text} type="button" className={clsx("btn", a.look)} onClick={a.run}>{a.text}</button>)}
          </div>
        )}
        {mode === "write" && !flat && <div className="slip bar" {...keep}>{sizes}{thumb ? colors : <>{stop}{done}</>}</div>}
        {mode === "place" && (
          <div className="slip bar">
            <span>好きな所へ</span>
            <button type="button" className="btn btn-quiet" onClick={B.dropPhoto}>やめる</button>
            <button type="button" className="btn btn-red" onClick={() => void B.paste()}>ここに貼る</button>
          </div>
        )}
        {mode === "chalk" && (
          <div className="slip bar">
            {sizes}
            <span className="bar-hint">触ると字、<wbr />なぞると絵</span>
            <button type="button" className="btn btn-quiet" onClick={() => B.setTool({ kind: "hand" })}>チョークを置く</button>
          </div>
        )}
        {mode === "eraser" && (
          <div className="slip bar">
            <span>こすると消えます</span>
            <button type="button" className="btn btn-quiet" onClick={() => B.setTool({ kind: "hand" })}>黒板消しを置く</button>
          </div>
        )}
      </div>

      <button ref={wholeBtn} type="button" className="whole" data-off="" data-under={mode !== null || say !== null || undefined} aria-label="黒板の全体を見る" title="黒板の全体を見る" onClick={() => engine.current?.showWhole()}>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />
          <rect x="8" y="9.500" width="8" height="5" rx="0.800" />
        </svg>
      </button>

      <div ref={tray} className="tray" role="toolbar" aria-label="チョークと黒板消し">
        {SLOTS.map((id) => {
          const on = tool.kind === "chalk" ? tool.color === id : tool.kind === id;
          const name = id === "eraser" ? "黒板消し" : id === "photo" ? "写真を貼る" : `${CHALK_NAME[id]}のチョーク`;
          return (
            <button key={id} type="button" data-slot={id} aria-pressed={id === "photo" ? undefined : on} aria-label={name} title={name} {...(writing ? keep : {})} onClick={() => hold(id)} />
          );
        })}
      </div>
      <input
        ref={file}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void B.choose(f).then(() => canvas.current?.focus({ preventScroll: true }));
        }}
      />

      <Posts
        list={B.articles}
        look={(id) => B.goto(id, false)}
        leave={() => { if (!pickedId.current) B.unpick(); }}
        open={(id) => {
          byKey.current = true;
          B.goto(id);
        }}
      />
      {B.failed && <Fallback list={B.articles} />}
    </div>
  );
}

type Say = { key: string; text: string; bad?: boolean; acts?: { text: string; look: string; run: () => void }[] };

function Sizes({ size, set }: { size: number; set: (n: number) => void }) {
  return (
    <span className="flex items-center" role="radiogroup" aria-label="字の大きさ">
      {SIZES.map((s, i) => (
        <button key={s.px} type="button" role="radio" aria-checked={size === s.px} aria-label={s.name} className="size" onClick={() => set(s.px)}>
          <span style={{ fontSize: [13, 17, 23][i] }}>あ</span>
        </button>
      ))}
    </span>
  );
}

function Colors({ now, set }: { now: ChalkColor; set: (c: ChalkColor) => void }) {
  return (
    <span className="flex items-center" role="radiogroup" aria-label="チョークの色">
      {CHALKS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={now === c} aria-label={CHALK_NAME[c]} className="dot" onClick={() => set(c)}>
          <span style={{ background: CHALK_CSS[c] }} />
        </button>
      ))}
    </span>
  );
}

type PostsProps = { list: ReturnType<typeof useBoard>["articles"]; look: (id: string) => void; leave: () => void; open: (id: string) => void };

/** 目で見ない人のための、書きこみの一覧。キーボードで送ると黒板もそこへ動き、Enter で吹き出しが開く */
function Posts({ list, look, leave, open }: PostsProps) {
  if (!list?.length) return null;
  return (
    <ul className="sr-only" aria-label="書きこみの一覧 (新しい順)">
      {[...list].reverse().slice(0, 60).map((a) => (
        <li key={a.id}>
          <button type="button" onFocus={() => look(a.id)} onBlur={leave} onClick={() => open(a.id)}>{articleLabel(a)}</button>
        </li>
      ))}
    </ul>
  );
}

/** WebGL2 が使えない端末では、読むだけの黒板にする */
function Fallback({ list }: { list: ReturnType<typeof useBoard>["articles"] }) {
  const [shown] = useState(40);
  return (
    <div className="absolute inset-0 z-30 overflow-y-auto bg-board p-6 pb-32 text-chalk">
      <p className="mb-6 text-sm opacity-80">この端末では黒板を描けないので、読むだけの表示にしています。</p>
      <ul className="mx-auto grid max-w-3xl gap-5 font-klee text-xl">
        {[...(list ?? [])].reverse().slice(0, shown).map((a) => (
          <li key={a.id}>
            {a.kind === "photo" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={a.src} alt={articleLabel(a)} className="max-w-60 bg-white p-2" />
            ) : a.kind === "text" ? <p className="whitespace-pre-wrap">{a.content}</p> : <p>(手がきの絵)</p>}
            <p className="mt-1 text-sm opacity-70">{a.signature}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
