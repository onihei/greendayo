import { hash, rng } from "@/lib/board/random";

// 便箋の柄。相手ごとに決まる。
const line = (c: string, deg: number, w: number, gap: number) => `repeating-linear-gradient(${deg}deg, ${c} 0 ${w}px, transparent ${w}px ${gap}px)`;
const dots = (c: string, r: number, gap: number) => `radial-gradient(circle at 50% 50%, ${c} ${r}px, transparent ${r + 0.6}px) 0 0 / ${gap}px ${gap}px`;

export type Paper = { name: string; css: string };
export const PAPERS: Paper[] = [
  { name: "桃のチェック", css: `${line("rgb(236 128 140 / .11)", 0, 7, 14)}, ${line("rgb(236 128 140 / .11)", 90, 7, 14)}, #fdf0ef` },
  { name: "若草の水玉", css: `${dots("rgb(92 160 116 / .19)", 2.4, 15)}, #ebf5ec` },
  { name: "たまご色の方眼", css: `${line("rgb(210 160 40 / .17)", 0, 1, 9)}, ${line("rgb(210 160 40 / .17)", 90, 1, 9)}, #fdf6da` },
  { name: "空色のしま", css: `${line("rgb(76 142 190 / .12)", 90, 5, 11)}, #eaf3f8` },
  { name: "ふじ色の水玉", css: `${dots("rgb(140 104 176 / .16)", 3.4, 19)}, #f3eef8` },
  { name: "みかんのななめじま", css: `${line("rgb(236 146 70 / .13)", 45, 4, 11)}, #fdf2e6` },
];
export const paperOf = (userId: string): Paper => PAPERS[Math.floor(rng(hash(`paper${userId}`))() * PAPERS.length)];

const URL_RE = /https?:\/\/[^\s<>"'、。）」]+/g;
/** 文から URL を抜き出す。字で書くのは残りの文だけにして、URL は押せる形で下に置く */
export function splitLinks(text: string): { text: string; links: string[] } {
  const links = text.match(URL_RE) ?? [];
  return { text: links.length ? text.replace(URL_RE, "").replace(/[ \t]+/g, " ").trim() : text, links: [...new Set(links)].slice(0, 5) };
}
export function linkLabel(url: string): string {
  try {
    const u = new URL(url);
    const s = decodeURI(u.host.replace(/^www\./, "") + (u.pathname === "/" ? "" : u.pathname));
    return s.length > 34 ? `${s.slice(0, 33)}…` : s;
  } catch {
    return url;
  }
}
