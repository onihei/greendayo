// ゲーム一覧とラボで使う絵を作る。node scripts/game-posters.mjs <撮った画面のフォルダ> <姉妹プロジェクトの親フォルダ>
import sharp from "sharp";
const [shots, repos] = process.argv.slice(2);
const W = 800, H = 420;
const list = {
  // 各ゲームの共有画像 (1200x630)
  kaeru: [`${repos}/kaeru/packages/web/public/og.jpg`],
  sumomo: [`${repos}/sumomo/packages/web/public/og.jpg`],
  nigi: [`${repos}/nigi/packages/web/public/ogp.jpg`],
  battlechat2: [`${repos}/battlechat2/packages/web/public/og.jpg`],
  perorian2: [`${repos}/perorian/packages/web/public/og.jpg`],
  hachinyanden: [`${repos}/hachinyanden/public/og.jpg`],
  // 共有画像がないものは、遊んでいる画面 (左, 上, 幅)
  nasbi: [`${shots}/cap/nasbi.png`, 0.1, 0.03, 0.8],
  ebic: [`${shots}/play/ebic_0.png`, 0, 0.165, 1],
  tower2: [`${shots}/play/tower2_1.png`, 0.29, 0.21, 0.55],
  tsumi: [`${shots}/play/tsumi_0.png`, 0.27, 0.19, 0.46],
  tuberun: [`${shots}/play/tuberun_4.png`, 0.14, 0.14, 0.72],
  kirin: [`${shots}/play/kirin_9.png`, 0.24, 0.2, 0.52],
  yomipoyo: [`${shots}/cap/yomipoyo.png`, 0.16, 0.02, 0.68],
};
for (const [id, [src, x, y, w]] of Object.entries(list)) {
  try {
    let s = sharp(src);
    if (w !== undefined) {
      const m = await s.metadata();
      const cw = Math.round(m.width * w), ch = Math.round((cw * H) / W);
      s = s.extract({ left: Math.round(m.width * x), top: Math.min(m.height - ch, Math.round(m.height * y)), width: cw, height: Math.min(ch, m.height) });
    }
    const i = await s.resize(W, H).webp({ quality: 80 }).toFile(`public/games/${id}.webp`);
    console.log(id, Math.round(i.size / 1024) + "KB");
  } catch (e) {
    console.log(id, "×", e.message);
  }
}
