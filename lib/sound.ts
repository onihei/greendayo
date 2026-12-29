"use client";

import { Synth, whenIdle } from "@/lib/board/engine/synth";
import { useUiStore } from "@/stores/ui";

/** サイトぜんたいで 1 つの音源。右上の音のボタンに従う */
export const synth = new Synth();

/** 音の出るページを開いたら、触られる前に、手のすいたときに用意しておく */
export function readySound(): void {
  whenIdle(() => synth.prepare());
}

let wired = false;
export function wireSound(): void {
  if (wired) return;
  wired = true;
  synth.on = useUiStore.getState().sound;
  useUiStore.subscribe((s) => {
    synth.on = s.sound;
    if (s.sound) synth.unlock();
  });
  for (const e of ["pointerdown", "pointerup", "touchend", "keydown"]) addEventListener(e, () => synth.unlock(), { passive: true, capture: true });
}
