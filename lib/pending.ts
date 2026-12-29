"use client";

import { useEffect, useState } from "react";

// サーバの返事を待っている書きこみ。電波が無いと、Firestore は断らずにいつまでも待つ。
// 出せたと思ったまま閉じると消えてしまうので、長く待っているものがあれば、画面で知らせる。

/** 番号 → 送りはじめた時刻 */
const going = new Map<number, number>();
const ears = new Set<() => void>();
let next = 0;

/** 送りはじめてから返事が来るまでを数える。返事が来たら、そのまま渡す */
export async function track<T>(p: Promise<T>): Promise<T> {
  const id = next++;
  going.set(id, performance.now());
  for (const f of ears) f();
  try {
    return await p;
  } finally {
    going.delete(id);
    for (const f of ears) f();
  }
}

/** 読みこみを待っているとき、「開いています」「電波を待っています」と出すまでの秒 */
const LATE = { slow: 1, stuck: 6 };

/** on のあいだの待ち具合。すぐ済むうちは空のまま。圏外だと分かっていれば、早めに stuck */
export function useLate(on: boolean): "" | "slow" | "stuck" {
  const [late, set] = useState<"" | "slow" | "stuck">("");
  useEffect(() => {
    set("");
    if (!on) return;
    const t = [setTimeout(() => set(navigator.onLine ? "slow" : "stuck"), LATE.slow * 1000), setTimeout(() => set("stuck"), LATE.stuck * 1000)];
    return () => t.forEach(clearTimeout);
  }, [on]);
  return late;
}

/** まだ届いていない書きこみがあるか。after 秒たっても返事が無いか、端末が圏外だと分かっているとき */
export function useStuck(after = 4): boolean {
  const [stuck, set] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(t);
      const rest = Math.min(...going.values()) + after * 1000 - performance.now();
      const on = going.size > 0 && (!navigator.onLine || rest <= 0);
      set(on);
      if (going.size && !on) t = setTimeout(look, rest + 10);
    };
    look();
    ears.add(look);
    window.addEventListener("online", look);
    window.addEventListener("offline", look);
    return () => {
      clearTimeout(t);
      ears.delete(look);
      window.removeEventListener("online", look);
      window.removeEventListener("offline", look);
    };
  }, [after]);
  return stuck;
}
