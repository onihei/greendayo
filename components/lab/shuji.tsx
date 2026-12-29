"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Ink } from "@/components/ink/ink";
import { handOfProfile } from "@/components/profile/sheet";
import { CorkBoard, Tacks } from "@/components/shell/cork-board";
import { Phrase } from "@/components/shell/phrase";
import { guestHand, setGuestHand } from "@/lib/board/guest";
import { loadGlyphs } from "@/lib/board/glyphs";
import { handOf } from "@/lib/board/hand";
import { rng } from "@/lib/board/random";
import { saveProfile } from "@/lib/firestore/profiles";
import { useMyProfile } from "@/lib/hooks/use-my-profile";
import { toJpeg } from "@/lib/image-resize";
import { brushable, brushSheet, drawBrush, flowerMark, SHEET, soaked, WORD_MAX } from "@/lib/ink/brush";
import { readDraft, writeDraft } from "@/lib/profile/draft";
import { useUiStore } from "@/stores/ui";

/** 教室の後ろに貼ってありそうな、その月のことば */
const WORDS = ["初日の出", "雪の朝", "旅立ち", "新学期", "青い空", "雨上がり", "天の川", "夏休み", "十五夜", "秋祭り", "読書の秋", "大そうじ"];
const MANY = 12;
const RED = "#df3b22";
const FLOWER = { x: 176, y: 262, seed: 5 };
const PAPER = "/tex/hanshi.webp";
/** 紙の絵には、しわと折り目のちがう 5 枚が横に並んでいる。となりどうしが同じ紙にならないように配る */
const PAPERS = 5;
const paperOf = (seed: number, n: number) => (n * 2 + (seed % 2)) % PAPERS;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** はじめは自分の字、あとは 5 つの型がかたよらないように 11 人 */
function people(own: number, turn: number): number[] {
  const r = rng(977 + turn * 7919);
  return [own, ...Array.from({ length: MANY - 1 }, (_, i) => Math.floor(r() * 4e8) * 5 + ((i + own + 1) % 5))];
}

export function Shuji() {
  const { profile, loading } = useMyProfile();
  const router = useRouter();
  const [word, setWord] = useState("");
  const [name, setName] = useState("");
  const [mine, setMine] = useState<number | null>(null);
  const [job, setJob] = useState<{ word: string; name: string; seeds: number[]; turn: number } | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [state, setState] = useState<"pick" | "saving" | "saved" | "failed">("pick");
  const [bad, setBad] = useState(false);
  const wall = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (loading || job) return;
    const own = profile ? handOfProfile(profile) : (readDraft(null)?.hand ?? guestHand());
    const w = WORDS[new Date().getMonth()], n = profile?.nickname || readDraft(null)?.nickname || "すしぺろ";
    setMine(own);
    setWord(w);
    setName(n);
    setJob({ word: w, name: n, seeds: people(own, 0), turn: 0 });
  }, [loading, profile, job]);

  const start = async (turn: number) => {
    if (mine === null) return;
    await loadGlyphs(word + name);
    if (!brushable(word).length) return setBad(true);
    setBad(false);
    setSel(null);
    setJob({ word, name, seeds: people(mine, turn), turn });
    scrollTo({ top: 0, behavior: "smooth" });
  };

  const pick = (seed: number) => {
    setState("pick");
    setSel(sel === seed ? null : seed);
  };

  const adopt = async () => {
    if (sel === null) return;
    setState("saving");
    try {
      if (profile) await saveProfile({ ...profile, hand: sel });
      else {
        setGuestHand(sel);
        if (readDraft(null)) writeDraft(null, { hand: sel });
      }
      setMine(sel);
      setState("saved");
    } catch (e) {
      console.error(e);
      setState("failed");
    }
  };

  const hang = async () => {
    if (sel === null || !job) return;
    useUiStore.getState().carry(await picture(job.word, job.name, sel, paperOf(sel, job.seeds.indexOf(sel))));
    router.push("/");
  };

  return (
    <CorkBoard title="習字の時間">
      <div className="shuji" data-card={sel !== null || undefined}>
      <form
        className="shuji-form"
        onSubmit={(e) => {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur();
          void start(job?.turn ?? 0);
        }}
      >
        <label>
          <span>ことば ({WORD_MAX}文字まで)</span>
          <input value={word} maxLength={WORD_MAX} onChange={(e) => setWord(e.target.value)} enterKeyHint="done" autoComplete="off" />
        </label>
        <label>
          <span>名前</span>
          <input value={name} maxLength={9} onChange={(e) => setName(e.target.value)} enterKeyHint="done" autoComplete="off" />
        </label>
        <Tacks />
        <button type="submit" className="btn btn-red" disabled={!word.trim()}>書いてもらう</button>
        {bad && <p role="alert"><Phrase text="その字は筆では書けません。ひらがなや漢字でためしてください。" /></p>}
      </form>
      <ul ref={wall} className="hanshi-wall" aria-label="12とおりの字で書いた半紙">
        {job?.seeds.map((s, i) => (
          <li key={`${job.word}|${job.name}|${s}`}>
            <Hanshi word={job.word} name={job.name} seed={s} n={i} own={s === mine} picked={s === sel} onPick={() => pick(s)} />
          </li>
        ))}
      </ul>
      <div className="shuji-more">
        <button type="button" className="btn btn-dark btn-big" onClick={() => void start((job?.turn ?? 0) + 1)}>ほかの人の字も見る</button>
      </div>
      {sel !== null && (
        <section className="ask slip shuji-card" aria-label="選んだ字">
          <div className="shuji-pen" aria-live="polite">
            <Ink
              key={`${sel}${state === "saved"}`}
              text={state === "saved" ? "これからは、この字で書きます。" : "黒板や手紙に書くと、こんな字になります。"}
              hand={sel}
              size={21}
              line={31}
              salt="lab"
              even
              write
            />
          </div>
          <button type="button" className="ask-close" onClick={() => setSel(null)} aria-label="閉じる">
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" /></svg>
          </button>
          {state === "failed" && <p className="text-[14px] text-red-ink" role="alert"><Phrase text="残せませんでした。もう一度ためしてください。" /></p>}
          <div className="ask-foot">
            <button type="button" className="btn btn-line" onClick={() => void hang()}>半紙を黒板に貼る</button>
            {state === "saved"
              ? <button type="button" className="btn btn-red" onClick={() => router.push("/")}>黒板に書きにいく</button>
              : sel === mine
                ? <span className="ask-count">いまの自分の字</span>
                : <button type="button" className="btn btn-red" disabled={state === "saving"} onClick={() => void adopt()}>自分の字にする</button>}
          </div>
        </section>
      )}
      </div>
    </CorkBoard>
  );
}

/** 半紙 1 枚。みんな、その人の速さで書く */
function Hanshi({ word, name, seed, n, own, picked, onPick }: { word: string; name: string; seed: number; n: number; own: boolean; picked: boolean; onPick: () => void }) {
  const box = useRef<HTMLButtonElement>(null);
  const ink = useRef<HTMLCanvasElement>(null);
  const red = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const done = useRef(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = ink.current;
    if (!width || !c) return;
    let raf = 0, on = true;
    const g = paper(c, width);
    /** 書き終わると、墨が紙になじんでいく */
    const settle = (slowly: boolean) => {
      const wet = soaked(c, seed);
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (!slowly) {
        g.clearRect(0, 0, c.width, c.height);
        g.drawImage(wet, 0, 0);
        return;
      }
      g.globalAlpha = 0.14;
      let left = 30;
      const step = () => {
        g.drawImage(wet, 0, 0);
        if (--left) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    void loadGlyphs(word + name).then(() => {
      if (!on) return;
      const s = brushSheet(word, name, seed);
      if (done.current || calm()) {
        drawBrush(g, s, 0, Infinity);
        return settle(false);
      }
      // 急ぐ人は 3 秒、ていねいな人は 5 秒半
      const rate = s.total / (5.6 - 3 * handOf(seed).mess), t0 = performance.now() + 200 + ((seed % 97) / 97) * 700;
      let last = 0;
      const step = (now: number) => {
        const t = Math.max(0, ((now - t0) / 1000) * rate);
        if (t > last) drawBrush(g, s, last, t);
        last = t;
        if (t < s.total) raf = requestAnimationFrame(step);
        else {
          done.current = true;
          settle(true);
        }
      };
      raf = requestAnimationFrame(step);
    });
    return () => {
      on = false;
      cancelAnimationFrame(raf);
    };
  }, [word, name, seed, width]);

  useEffect(() => {
    const c = red.current;
    if (!c || !width || !picked) return;
    const g = paper(c, width), s = flowerMark(FLOWER.seed + (seed % 50));
    g.translate(FLOWER.x, FLOWER.y);
    if (calm()) return drawBrush(g, s, 0, Infinity, RED);
    let raf = 0, last = 0;
    const t0 = performance.now(), rate = s.total / 0.85;
    const step = (now: number) => {
      const t = ((now - t0) / 1000) * rate;
      drawBrush(g, s, last, t, RED);
      last = t;
      if (t < s.total) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [picked, seed, width]);

  const r = rng(seed ^ 0x77);
  return (
    <button ref={box} type="button" className="hanshi" aria-pressed={picked} aria-label={own ? "自分の字" : `${n + 1}枚目の字`} onClick={onPick} style={{ "--tilt": `${((r() - 0.5) * 1.5).toFixed(2)}deg`, "--flip": r() < 0.5 ? -1 : 1, "--paper": paperOf(seed, n), animationDelay: `${n * 28}ms` } as React.CSSProperties}>
      <i className="hanshi-paper" />
      <canvas ref={ink} aria-hidden />
      {picked && <canvas ref={red} className="hanshi-red" aria-hidden />}
      <Tacks />
      {own && <em>自分の字</em>}
    </button>
  );
}

/** 半紙の mm で描ける canvas にする */
function paper(c: HTMLCanvasElement, width: number): CanvasRenderingContext2D {
  const k = (width * Math.min(3, window.devicePixelRatio || 1)) / SHEET.w;
  c.width = Math.round(SHEET.w * k);
  c.height = Math.round(SHEET.h * k);
  const g = c.getContext("2d")!;
  g.scale(k, k);
  return g;
}

/** 黒板に貼るための、花丸つきの写真 */
async function picture(word: string, name: string, seed: number, sheet: number): Promise<File> {
  const c = document.createElement("canvas"), k = 900 / SHEET.w;
  c.width = 900;
  c.height = Math.round(SHEET.h * k);
  const g = c.getContext("2d")!, img = new Image();
  img.src = PAPER;
  await img.decode().catch(() => {});
  g.fillStyle = "#f8f6ee";
  g.fillRect(0, 0, c.width, c.height);
  const w = img.naturalWidth / PAPERS;
  if (w) g.drawImage(img, w * sheet, 0, w, img.naturalHeight, 0, 0, c.width, c.height);
  const ink = document.createElement("canvas");
  drawBrush(paper(ink, 900 / Math.min(3, window.devicePixelRatio || 1)), brushSheet(word, name, seed), 0, Infinity);
  g.drawImage(soaked(ink, seed), 0, 0, c.width, c.height);
  g.scale(k, k);
  g.globalCompositeOperation = "multiply";
  g.translate(FLOWER.x, FLOWER.y);
  drawBrush(g, flowerMark(FLOWER.seed + (seed % 50)), 0, Infinity, RED);
  return new File([await toJpeg(c, 0.9)], "hanshi.jpg", { type: "image/jpeg" });
}
