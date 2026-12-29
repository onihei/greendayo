"use client";

import { useSyncExternalStore } from "react";
import { useUiStore } from "@/stores/ui";

// 校内放送の声。ひとつの audio を使い回す (iOS では、指で触ったときに鳴らしたものだけが、あとから勝手に鳴らせる)
let el: HTMLAudioElement | null = null;
let talking = false;
const subs = new Set<() => void>();
const set = (v: boolean) => {
  if (v === talking) return;
  talking = v;
  subs.forEach((f) => f());
};

function player(): HTMLAudioElement {
  if (!el) {
    el = new Audio();
    el.preload = "auto";
    el.addEventListener("playing", () => set(true));
    for (const k of ["pause", "ended", "error"]) el.addEventListener(k, () => set(false));
    el.addEventListener("ended", next);
  }
  return el;
}

let queue: string[] = [];

/** 続けて話す。前の話は切り上げる */
export function say(...names: string[]): void {
  queue = names;
  next();
}
function next(): void {
  const name = queue.shift();
  if (!name || !useUiStore.getState().sound) return;
  const a = player();
  a.src = `/voice/${name}.m4a`;
  a.play().catch(() => set(false));
}
export function hush(): void {
  queue = [];
  el?.pause();
}
// 話している途中で音を消したら、すぐに黙る
useUiStore.subscribe((s, before) => {
  if (before.sound && !s.sound) hush();
});
export const useTalking = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => talking,
    () => false,
  );
