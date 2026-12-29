// ボタンを押すと、そのボタンが消えたり入れかわったりすることが多い。指が続けて 2 度触れたとき、
// 2 度めが下から出てきた別のものを押してしまわないように、少しのあいだ同じ所を無視する。

/** 押してからの長さ (ミリ秒) と、同じ所とみなす広さ (px) */
const SAME = { time: 450, near: 40 };
const HIT = "button, a, label, input, textarea, canvas, [role=button]";
const hit = (e: Event) => (e.target instanceof Element ? e.target.closest(HIT) ?? e.target : null);
const nameOf = (e: Element) => `${e.tagName}|${e.getAttribute("aria-label") ?? ""}|${e.textContent}`;

export function guardDoubleTap(): () => void {
  let last: { el: Element; name: string; x: number; y: number; t: number } | null = null;
  /** いま無視している指が、離れるまで */
  let deaf = false;
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const down = (e: PointerEvent) => {
    const el = hit(e);
    deaf = !!last && !!el && e.timeStamp - last.t < SAME.time && Math.hypot(e.clientX - last.x, e.clientY - last.y) < SAME.near
      && !(el === last.el && nameOf(el) === last.name);
    if (deaf) stop(e);
  };
  const rest = (e: Event) => { if (deaf) stop(e); };
  const click = (e: MouseEvent) => {
    if (deaf) {
      deaf = false;
      stop(e);
      return;
    }
    // detail が 0 のものは、キーボードで押した
    const el = e.detail ? hit(e) : null;
    last = el?.matches("button, a") ? { el, name: nameOf(el), x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
  };
  const on = { capture: true, passive: false };
  window.addEventListener("pointerdown", down, on);
  for (const k of ["pointerup", "mousedown", "mouseup", "dblclick"] as const) window.addEventListener(k, rest, on);
  window.addEventListener("click", click, on);
  return () => {
    window.removeEventListener("pointerdown", down, on);
    for (const k of ["pointerup", "mousedown", "mouseup", "dblclick"] as const) window.removeEventListener(k, rest, on);
    window.removeEventListener("click", click, on);
  };
}
