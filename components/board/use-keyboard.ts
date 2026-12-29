"use client";

import { useEffect, useState } from "react";

export type Keyboard = {
  /** 画面のキーボードの高さ。出ていなければ 0 */
  height: number;
  /** 見えている範囲の、上の端と下の端 (position: fixed の座標) */
  top: number;
  bottom: number;
  /** 見えている範囲の下に、隠れている高さ */
  below: number;
};

const NONE: Keyboard = { height: 0, top: 0, bottom: 0, below: 0 };

/** いまのキーボードのようす */
export function readKeyboard(): Keyboard {
  const v = window.visualViewport;
  if (!v) return NONE;
  // iPhone は、キーボードが出ると見える窓だけが縮んで動く。innerHeight はページによって縮んだり縮まなかったりするので、
  // position: fixed の土台の高さ (clientHeight) と比べる
  const page = document.documentElement.clientHeight;
  const h = Math.round(page - v.height);
  // 指で拡大しているときの差は、キーボードではない
  if (h <= 120 || v.scale >= 1.05) return NONE;
  const bottom = Math.round(v.offsetTop + v.height);
  return { height: h, top: Math.round(v.offsetTop), bottom, below: Math.max(0, Math.round(page - bottom)) };
}

/** 画面のキーボードに隠れていない範囲 */
export function useKeyboard(): Keyboard {
  const [k, set] = useState(NONE);
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return;
    const f = () => {
      const n = readKeyboard();
      set((o) => (n.height === o.height && n.top === o.top && n.bottom === o.bottom ? o : n));
    };
    v.addEventListener("resize", f);
    v.addEventListener("scroll", f);
    f();
    return () => {
      v.removeEventListener("resize", f);
      v.removeEventListener("scroll", f);
    };
  }, []);
  return k;
}
