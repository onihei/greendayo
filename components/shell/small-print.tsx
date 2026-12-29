import { Tacks } from "./cork-board";

/** ページのいちばん下の、小さな決まりごと。壁では両はしを留める */
export const SmallPrint = ({ pinned = false }: { pinned?: boolean }) => (
  <footer className="small-print">
    {pinned && <Tacks />}
    <a href="/terms.html">利用規約</a>
    <a href="/privacy-policy.html">プライバシーポリシー</a>
    <a href="/credits.html">つかっているもの</a>
  </footer>
);
