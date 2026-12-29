/** 残りがこの数になったら知らせる */
const NEAR = 20;
const lengthOf = (s: string) => [...s].length;

/** 書ける数をこえているか。変換の途中で切られないように、入力欄では止めず、出すときに止める */
export const over = (text: string, max: number): boolean => lengthOf(text) > max;

/** あと何字書けるか。少なくなったときだけ出す */
export function Left({ text, max }: { text: string; max: number }) {
  const n = max - lengthOf(text);
  if (n > Math.min(NEAR, max / 4)) return null;
  return <p role="status" className="left-count" data-over={n < 0 || undefined}>{n < 0 ? `${-n}字 多い` : `残り ${n}字`}</p>;
}
