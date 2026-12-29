const KEY = "susipero:hand";

/** まだ会員でない人の筆跡。端末に覚えておき、会員になったら引き継ぐ */
export function guestHand(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    if (Number.isInteger(v) && v > 0) return v;
    const n = 1 + Math.floor(Math.random() * 0x7ffffffe);
    localStorage.setItem(KEY, String(n));
    return n;
  } catch {
    return 20261229;
  }
}

/** 字を選びなおしたとき */
export function setGuestHand(seed: number): void {
  try {
    localStorage.setItem(KEY, String(seed));
  } catch {
    // 覚えられなくても、選んだ字は見られる
  }
}
