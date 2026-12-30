"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { Ink } from "@/components/ink/ink";
import { Phrase } from "@/components/shell/phrase";
import { hash, rng } from "@/lib/board/random";
import type { Game } from "@/lib/games";

const PINS = ["#c8372d", "#2b6fa8", "#e0a526", "#3d8a55", "#f1efe8"];
const KEY = "susipero:played";

const load = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** コルク板に貼ったポスター。いちばん上は、日替わりの 1 本 today。文には、折り返してよい所の印が入れてある */
export function Posters({ games, today }: { games: Game[]; today: string }) {
  const [played, setPlayed] = useState<string[]>([]);
  useEffect(() => setPlayed(load()), []);
  const play = (id: string) => {
    if (played.includes(id)) return;
    const next = [...played, id];
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // 覚えられなくても遊べる
    }
    // 移ったあとに押しておく (戻ってきたときに押してある)
    setTimeout(() => setPlayed(next), 600);
  };
  const list = [...games].sort((a, b) => Number(b.id === today) - Number(a.id === today));
  return (
    <ul className="posters">
      {list.map((g, i) => <li key={g.id} className={clsx(i === 0 && "poster-top")}><Poster g={g} top={i === 0} done={played.includes(g.id)} onPlay={() => play(g.id)} />{i === 0 && <Memo />}</li>)}
    </ul>
  );
}

function Poster({ g, top, done, onPlay }: { g: Game; top: boolean; done: boolean; onPlay: () => void }) {
  const r = rng(hash(`poster${g.id}`));
  const tilt = (r() - 0.5) * (top ? 1.4 : 3.2);
  const pin = PINS[Math.floor(r() * PINS.length)];
  return (
    <a
      href={g.url}
      target={g.id}
      rel="noopener"
      className="poster"
      style={{ "--tilt": `${tilt.toFixed(2)}deg`, "--swing": `${(r() - 0.5) * 2 > 0 ? 1.2 : -1.2}deg` } as React.CSSProperties}
      onClick={onPlay}
      onAuxClick={(e) => e.button === 1 && onPlay()}
    >
      <Pin color={pin} x={48 + r() * 4} />
      {top && <b className="poster-today">きょうの1本</b>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/games/${g.image ?? g.id}.webp`} width={800} height={420} alt="" loading="lazy" style={{ background: g.tone }} />
      <span className="poster-text">
        <strong><Phrase text={g.title} /></strong>
        <em><Phrase text={g.subtitle} /></em>
        <span><Phrase text={g.description} /></span>
      </span>
      {done && <i className="played" style={{ rotate: `${(-14 + r() * 10).toFixed(1)}deg` }}>あそんだ</i>}
    </a>
  );
}

/** 広い画面で、いちばん上のポスターの下に留めるメモ */
const Memo = () => (
  <p className="memo">
    <Pin color="#c8372d" />
    <Ink text={"ログインしなくても\nぜんぶ遊べます"} hand={1002} size={23} line={34} color="#26375f" salt="memo" />
  </p>
);

/** 頭の高さごとの太さ (px)。まっすぐ来る光で板に落ちる影は、この輪を光の向きにずらして重ねた形になる */
const PIN = [[2, 1.1], [4, 7.6], [6, 6.6], [8, 4.2], [10, 3.7], [12, 3.7], [14, 4.4], [16, 5.6], [18, 5.6]];

/** 正面から見た画びょう。頭のすぐ下には、いつもうすい影がある。日が当たると、針の根元から頭の形の影がのびる */
export const Pin = ({ color, x = 50 }: { color: string; x?: number }) => (
  <svg className="pin" viewBox="-15 -15 30 30" aria-hidden style={{ left: `${x}%` }}>
    <circle cx="0.500" cy="1.300" r="11" fill="url(#pin-rest)" />
    <g className="pin-shade">{PIN.map(([h, r]) => <circle key={h} r={r} fill="#241200" style={{ "--h": h } as React.CSSProperties} />)}</g>
    <circle r="7.900" fill={color} />
    <circle r="7.900" fill="url(#pin-rim)" />
    <circle cx="0.500" cy="0.700" r="6.100" fill="#1c0800" opacity="0.26" />
    <circle cx="-0.900" cy="-1.200" r="5.700" fill={color} />
    <circle cx="-0.900" cy="-1.200" r="5.700" fill="url(#pin-top)" />
    <ellipse cx="-3" cy="-3.500" rx="1.900" ry="1.150" fill="#fff" opacity="0.72" transform="rotate(-38 -3 -3.500)" />
    <defs>
      <radialGradient id="pin-rest"><stop offset="0.6" stopColor="#241200" stopOpacity="0.36" /><stop offset="0.78" stopColor="#241200" stopOpacity="0.13" /><stop offset="1" stopColor="#241200" stopOpacity="0" /></radialGradient>
      <linearGradient id="pin-rim" x1="0.2" y1="0.1" x2="0.8" y2="0.92"><stop offset="0" stopColor="#fff" stopOpacity="0.4" /><stop offset="0.45" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#1c0800" stopOpacity="0.5" /></linearGradient>
      <radialGradient id="pin-top" cx="0.36" cy="0.3" r="0.8"><stop offset="0" stopColor="#fff" stopOpacity="0.3" /><stop offset="0.5" stopColor="#fff" stopOpacity="0.04" /><stop offset="1" stopColor="#1c0800" stopOpacity="0.3" /></radialGradient>
    </defs>
  </svg>
);
