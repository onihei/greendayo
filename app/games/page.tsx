import { Posters } from "@/components/games/posters";
import { CorkBoard } from "@/components/shell/cork-board";
import { GAMES } from "@/lib/games";

export const metadata = { title: "ゲーム", description: "ログインなしで、ブラウザですぐ遊べるゲーム。" };

/** 日付が変わったら、10 分のうちに貼りかえる */
export const revalidate = 600;

export default function GamesPage() {
  // 日本の日付で、毎日 1 本ずつ順番に
  const today = GAMES[Math.floor((Date.now() + 9 * 3600e3) / 86400e3) % GAMES.length].id;
  return (
    <CorkBoard title="休み時間のゲーム">
      <Posters games={GAMES} today={today} />
    </CorkBoard>
  );
}
