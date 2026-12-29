"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { glyphReady, loadGlyphs, normalize } from "@/lib/board/glyphs";
import { hash } from "@/lib/board/random";
import { synth } from "@/lib/sound";
import { chalked, CHALK_NIB, drawPen, PEN, penOf, penRate, penText, type PenText } from "@/lib/ink/pen";

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

type Props = {
  text: string;
  /** その人の字の種 */
  hand: number;
  size?: number;
  /** 行の間隔 (px)。罫線に合わせるときに指定する */
  line?: number;
  /** 罫線のある紙に書くとき。字の下の端を、行の下の端からこの高さ (px) にそろえる */
  sit?: number;
  color?: string;
  /** 同じ文でも、書くたびに少しちがう字にする */
  salt?: string;
  align?: "left" | "center" | "right";
  /** 1 行に収まるまで小さくする。この大きさより小さくはせず、そこからは折り返す */
  fit?: number;
  /** 短い文を、最後の行に 1 字だけ残さないように、行の長さをそろえて折り返す */
  even?: boolean;
  /** 黒板の字を小さく写す。書いて見せることはできない */
  chalk?: boolean;
  /** 1 画ずつ書いて見せる。"more" は、文がまだ届いている途中 */
  write?: boolean | "more";
  onWritten?: () => void;
  className?: string;
};

/** ペンで紙に書いた字。読み上げや検索のために、同じ文を文字でも置く */
export function Ink({ text, hand, size = 21, line, sit, color, salt = "", align = "left", fit, even, chalk, write = false, onWritten, className }: Props) {
  const box = useRef<HTMLSpanElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [wrap, setWrap] = useState(0);
  /** 書き順を取りに行って、もどってきた文。取れなかった字は、端末の字で書く */
  const [tried, setTried] = useState<string | null>(null);
  const [, setTurn] = useState(0);
  const seen = useRef({ cost: 0, at: 0, raf: 0, key: "", done: false });
  const cb = useRef(onWritten);
  cb.current = onWritten;
  const pen = color ?? penOf(hand);

  useIso(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setWrap(Math.floor(el.clientWidth));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const full = [...normalize(text)].every(glyphReady);
  const ready = full || tried === text;
  useEffect(() => {
    if (full) return;
    let on = true, n = 0, t: ReturnType<typeof setTimeout> | undefined;
    const go = () => void loadGlyphs(text).then(() => {
      if (!on) return;
      setTried(text);
      setTurn((v) => v + 1);
      if (n++ < 6) t = setTimeout(go, 5000 * n);
    });
    go();
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [text, full]);

  useIso(() => {
    const c = cv.current;
    if (!c || !wrap) return;
    const s = seen.current;
    let px = size;
    if (fit) {
      const one = penText(text, size, 1e5, hand, hash(salt), 1).layout.width;
      px = Math.max(fit, Math.min(size, (size * (wrap - size * 0.12)) / Math.max(1, one)));
    }
    const key = `${hand}|${px}|${wrap}|${salt}|${pen}|${sit}`;
    const pad = Math.ceil(px * 0.35);
    const lay = (w: number) => penText(text, px, w, hand, hash(salt), line ? line / px : PEN.pitch, sit, chalk ? CHALK_NIB : undefined);
    let t: PenText = lay(wrap - px * 0.08);
    if (even && text.length < 90 && t.layout.height > px * 2) {
      const h = t.layout.height, n = t.layout.splits;
      for (let a = wrap * 0.45, b = wrap, i = 0; i < 6; i++) {
        const m = (a + b) / 2, u = lay(m);
        if (u.layout.height > h || u.layout.splits > n) a = m;
        else {
          b = m;
          t = u;
        }
      }
    }
    const w = wrap + pad * 2, h = Math.ceil(t.layout.height) + pad * 2;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const shift = align === "left" ? 0 : Math.max(0, (wrap - t.layout.width) * (align === "center" ? 0.5 : 1));
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      s.at = 0;
    }
    c.style.width = `${w}px`;
    c.style.height = `${h}px`;
    c.style.margin = `${-pad}px 0 ${-pad}px ${-pad}px`;
    const g = c.getContext("2d")!;
    const place = () => g.setTransform(dpr, 0, 0, dpr, (pad + shift) * dpr, pad * dpr);
    const wipe = () => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
    };
    if (!ready) return;
    cancelAnimationFrame(s.raf);
    const animate = write && !still();
    if (key !== s.key || !write) s.cost = s.key === "" || !animate ? 0 : s.cost;
    s.key = key;
    if (!animate) {
      wipe();
      place();
      drawPen(g, t, pen, 0, Infinity);
      if (chalk) chalked(g, dpr);
      s.cost = t.total;
      if (write !== "more" && write && !s.done) {
        s.done = true;
        cb.current?.();
      }
      return;
    }
    // 書いてあるところまでを描き直して、続きを書く
    wipe();
    place();
    drawPen(g, t, pen, 0, s.cost);
    let last = performance.now();
    const rate = penRate(t.total);
    // まだ届いている途中なら、折り返しで動くかもしれない最後の 3 字は待つ
    const hold = write === "more" ? t.layout.chars.slice(-3).reduce((n, ch) => n + ch.inks.length + (ch.stamp ? 1 : 0), 0) : 0;
    const end = hold ? (t.parts[t.parts.length - hold]?.from ?? 0) : t.total;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const speed = write === "more" ? Math.min(PEN.fast, Math.max(PEN.slow * 1.6, (end - s.cost) / PEN.chase)) : rate;
      const to = Math.min(end, s.cost + speed * dt);
      // 画の書きはじめに、ペン先の音
      if (t.parts.some((q) => q.from >= s.cost && q.from < to)) synth.pen();
      place();
      drawPen(g, t, pen, s.cost, to);
      s.cost = to;
      if (to < end) s.raf = requestAnimationFrame(step);
      else if (write !== "more" && !s.done) {
        s.done = true;
        cb.current?.();
      }
    };
    s.raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(s.raf);
  }, [text, hand, size, fit, even, chalk, line, sit, wrap, pen, salt, align, write, ready, full]);

  return (
    <span ref={box} className={`ink ${className ?? ""}`}>
      <span className="sr-only">{text}</span>
      <canvas ref={cv} aria-hidden />
    </span>
  );
}
