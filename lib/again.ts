// 読めなかった絵を、間をおいて読み直す。電波が切れたりつながったりする所で、白い写真のままにしない。

/** 何秒たったら読み直すか。圏外のあいだは数えず、つながってから数える */
export const AGAIN = [1.6, 5, 15];

export async function rest(n: number): Promise<void> {
  if (!navigator.onLine) await new Promise<void>((ok) => window.addEventListener("online", () => ok(), { once: true }));
  await new Promise((ok) => setTimeout(ok, AGAIN[n] * 1000));
}

/** もう無いと分かっているか。電波のせいで読めないだけなら false */
export const missing = (src: string): Promise<boolean> =>
  fetch(src, { method: "HEAD" }).then((r) => r.status >= 400 && r.status < 500, () => false);

/** ページの中の <img> も、同じように読み直す */
export function mendImages(): () => void {
  const tried = new WeakMap<HTMLImageElement, number>();
  const mend = async (im: HTMLImageElement) => {
    const n = tried.get(im) ?? 0, src = im.src;
    if (!src || n >= AGAIN.length) return;
    tried.set(im, n + 1);
    await rest(n);
    if (im.isConnected && im.src === src && !im.naturalWidth) im.src = src;
  };
  const onError = (e: Event) => {
    if (e.target instanceof HTMLImageElement) void mend(e.target);
  };
  document.addEventListener("error", onError, true);
  // ここより先に読めなかったもの
  for (const im of document.images) if (im.complete && !im.naturalWidth) void mend(im);
  return () => document.removeEventListener("error", onError, true);
}
