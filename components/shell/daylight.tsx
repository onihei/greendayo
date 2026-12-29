"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { clock } from "@/lib/clock";
import { DAYLIGHT, daylight, roomAt, type Sunlight } from "@/lib/daylight";

/** いま壁にかかっている光。別のタブへ移っても、はじめの 1 コマから同じ光が当たっているように、1 つだけ取っておく */
let light: { key: string; sun: Sunlight; urls: string[] } | null = null;
let making = "";
const watchers = new Set<() => void>();
const root = () => document.documentElement.style;

/** 幅 width のページの光を焼いて、差しかえる。幅は広めにきざむので、スクロールバーの有無では焼き直さない */
async function shine(width: number): Promise<void> {
  const now = clock(), w = Math.ceil(width / 60) * 60, key = `${w}/${Math.floor(now.getTime() / DAYLIGHT.every / 1000)}`;
  if (light?.key === key || making === key) return;
  making = key;
  const sun = daylight(now, w);
  const urls = await Promise.all([sun.paper, sun.ground].map(async (c) => {
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok));
    if (!b) return "";
    const url = URL.createObjectURL(b), im = new Image();
    im.src = url;
    // 絵がそろってから差しかえる。先に差しかえると、一瞬だけ光が消える
    await im.decode().catch(() => {});
    return url;
  }));
  if (making !== key || urls.includes("")) return urls.forEach((u) => u && URL.revokeObjectURL(u));
  making = "";
  const old = light?.urls ?? [];
  light = { key, sun, urls };
  root().setProperty("--sun-paper", `url(${urls[0]})`);
  root().setProperty("--sun-ground", `url(${urls[1]})`);
  root().setProperty("--sun-size", `${sun.wide}px ${sun.tall}px`);
  root().setProperty("--sun-on", "1");
  setTimeout(() => old.forEach((u) => URL.revokeObjectURL(u)), 1000);
  watchers.forEach((f) => f());
}

const OUT: Record<string, string> = { board: "--out-board", cork: "--out-wall", lab: "--out-wall", desk: "--out-desk" };
/** Android のブラウザの帯も、いま見ている壁や机の色にする (iPhone は、ページの地の色を自分で見る) */
const tellBrowser = (place: string) => document.querySelector('meta[name="theme-color"]')?.setAttribute("content", root().getPropertyValue(OUT[place]));

/** 看板と下タブの明るさ、紙の影の向きを、いまの時刻に合わせる。黒板を見ているあいだに、ほかのページの光も焼いておく */
export function useRoom(place: string) {
  const here = useRef(place);
  useEffect(() => tellBrowser((here.current = place)), [place]);
  useLayoutEffect(() => {
    const set = () => {
      for (const [name, value] of roomAt(clock())) root().setProperty(name, value);
      tellBrowser(here.current);
    };
    set();
    let at = Date.now();
    // 端末が眠っていたり、ほかのタブを見ていたりしたあとは、待たずにいまの明るさにする
    const look = () => {
      if (document.hidden || Date.now() - at < DAYLIGHT.every * 1000) return;
      at = Date.now();
      set();
      void shine(document.documentElement.clientWidth);
    };
    const t = setInterval(look, 2000);
    document.addEventListener("visibilitychange", look);
    const early = setTimeout(() => void shine(document.documentElement.clientWidth), 2500);
    return () => {
      clearInterval(t);
      clearTimeout(early);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
}

/** 紙にも物にもかかる、窓の光。ページといっしょに動く。画びょうの影は、日の当たる所だけ濃くする */
export function Daylight() {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const page = box.current?.parentElement;
    if (!page) return;
    const pins = () => {
      if (!light) return;
      const p = page.getBoundingClientRect();
      for (const el of page.querySelectorAll<HTMLElement | SVGElement>(".pin, .tack")) {
        const r = el.getBoundingClientRect();
        el.style.setProperty("--lit", light.sun.beamAt(r.left + r.width / 2 - p.left, r.top + r.height / 2 - p.top).toFixed(2));
      }
    };
    const fit = () => {
      page.style.setProperty("--page-w", `${page.clientWidth}px`);
      void shine(page.clientWidth);
      pins();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(page);
    watchers.add(pins);
    return () => {
      ro.disconnect();
      watchers.delete(pins);
    };
  }, []);
  return <div ref={box} className="daylight" aria-hidden />;
}

/** 壁・机・コルクのすぐ上に重ねる、強いほうの光。この上に置く紙は position を付けておく */
export const GroundLight = () => <i className="groundlight" aria-hidden />;
