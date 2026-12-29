import { create } from "zustand";

type UiState = {
  /** ログインの案内を出しているとき、その理由。null なら閉じている */
  login: { why: string } | null;
  openLogin: (why?: string) => void;
  closeLogin: () => void;
  /** よその画面から黒板へ持っていく、書きかけの文 */
  poured: string | null;
  pour: (text: string | null) => void;
  /** よその画面から黒板へ持っていく、貼る前の写真 */
  carried: File | null;
  carry: (photo: File | null) => void;
  /** 黒板で見せたい書きこみ */
  seek: string | null;
  setSeek: (id: string | null) => void;
  /** プロフィール帳を開いたら、アンケートの続きから聞く */
  asked: boolean;
  setAsked: (on: boolean) => void;
  /** 触ったときの音 */
  sound: boolean;
  setSound: (on: boolean) => void;
};

const KEY = "susipero:sound";
const saved = () => {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
};

export const useUiStore = create<UiState>((set) => ({
  login: null,
  openLogin: (why = "") => set({ login: { why } }),
  closeLogin: () => set({ login: null }),
  poured: null,
  pour: (poured) => set({ poured }),
  carried: null,
  carry: (carried) => set({ carried }),
  seek: null,
  setSeek: (seek) => set({ seek }),
  asked: false,
  setAsked: (asked) => set({ asked }),
  sound: typeof window === "undefined" ? true : saved(),
  setSound: (sound) => {
    try {
      localStorage.setItem(KEY, sound ? "on" : "off");
    } catch {
      // 覚えられなくても、今回の切り替えは効く
    }
    set({ sound });
  },
}));
