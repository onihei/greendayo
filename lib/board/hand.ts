import { hash, rng } from "./random";

/**
 * 字のくせ。同じ人はいつも同じ字を書く。
 * 書き順データの骨組みを、この数字でゆがめて「その人の字」にする。長さはどれも字の大きさに対する比。
 */
export type Hand = {
  seed: number;
  /** 右上がり。横線 1 に対して上がる量 */
  rise: number;
  /** 縦線の傾き。正で右に倒れる */
  slant: number;
  /** 字の幅 */
  aspect: number;
  /** 漢字に対する、かなの大きさ */
  kana: number;
  /** 角の丸さ 0..1 */
  round: number;
  /** 線のゆれと、字の置き場所のばらつき 0..1 */
  mess: number;
  /** 字と字のあいだ */
  gap: number;
  /** 行の傾き (rad) */
  drift: number;
  /** チョークの太さの倍率 */
  weight: number;
};

type Kind = Omit<Hand, "seed" | "drift">;

// 5 つの型を土台にして、人ごとに少しずらす
const KINDS: Kind[] = [
  // 先生の字
  { rise: 0.05, slant: 0.0, aspect: 1.0, kana: 0.9, round: 0.08, mess: 0.14, gap: 0.02, weight: 1.0 },
  // 丸文字
  { rise: 0.0, slant: 0.0, aspect: 1.05, kana: 0.99, round: 0.95, mess: 0.24, gap: 0.05, weight: 1.12 },
  // 急いで書いた字
  { rise: 0.14, slant: 0.1, aspect: 0.92, kana: 0.82, round: 0.34, mess: 0.58, gap: -0.05, weight: 0.94 },
  // 角ばった字
  { rise: -0.01, slant: 0.0, aspect: 1.07, kana: 0.93, round: 0.0, mess: 0.32, gap: 0.03, weight: 1.08 },
  // 細長い字
  { rise: 0.08, slant: -0.05, aspect: 0.83, kana: 0.86, round: 0.2, mess: 0.3, gap: 0.01, weight: 0.9 },
];

/** 自分で選んでいない人の筆跡の種 */
export function handSeed(userId: string): number {
  return hash(`hand:${userId}`);
}

export function handOf(n: number): Hand {
  // 種は 0 以上の整数。小数やマイナスが来ても、どれかの字になる
  const seed = n >>> 0;
  const r = rng(seed);
  const k = KINDS[seed % KINDS.length];
  const j = (w: number) => (r() * 2 - 1) * w;
  return {
    seed,
    rise: k.rise + j(0.022),
    slant: k.slant + j(0.03),
    aspect: k.aspect + j(0.03),
    kana: k.kana + j(0.03),
    round: Math.min(1, Math.max(0, k.round + j(0.08))),
    mess: Math.min(1, Math.max(0.08, k.mess + j(0.08))),
    gap: k.gap + j(0.015),
    drift: j(0.016),
    weight: k.weight + j(0.06),
  };
}

/** 日直の字。日付と日直の欄に使う */
export const CLERK: Hand = { seed: 77, ...KINDS[0], mess: 0.12, drift: 0 };
