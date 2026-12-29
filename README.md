# すしぺろ (susipero.com)

みんなで 1 枚の黒板に書く、会員サイト風の Web アプリ。どこにでもチョークで書けて、だれでも消せて、足りなくなったら板を広げられる。
ほかに、手紙 (2 人の交換ノート)、ゲームとラボの貼り紙、アンケートに答えると AI が自己紹介文を書くプロフィールがある。

## セットアップ

```bash
cp .env.local.example .env.local      # 値を埋める (自己紹介文を試すなら CLAUDE_API_KEY も)
npm install
npm run dev                            # http://localhost:3000
```

`npm run dev` は、そのままだと本番の Firestore につながる。書いて試すときのエミュレータの使い方は、[`CLAUDE.md`](CLAUDE.md) の「開発」を参照。

## デプロイ

```bash
bash deploy/deploy.sh
```

`firestore.rules` は、これでは公開されない。直したら、Firebase コンソールから手で公開する。
詳細は [`deploy/CUTOVER.md`](deploy/CUTOVER.md)。

## 技術構成

| レイヤ | 採用 |
|--------|------|
| フレームワーク | Next.js 16 (App Router) + TypeScript |
| スタイル | Tailwind CSS v4 |
| 描画 | 自作の WebGL2 (黒板) / Canvas 2D (ペンと筆の字) |
| 認証 | Firebase Auth (GitHub / X) |
| データベース | Cloud Firestore (`onSnapshot` 直叩き) |
| クライアント状態 | Zustand |
| AI | Anthropic Claude (`claude-opus-5-6`) |
| ホスティング | さくらVPS / pm2 + nginx |
| ファイル保管 | `/var/lib/susipero/uploads/` (nginx 直配信) |

詳しい構造は [`CLAUDE.md`](CLAUDE.md)、手触りの数値は [`docs/feel.md`](docs/feel.md)、素材の出どころと権利は [`docs/assets.md`](docs/assets.md) を参照。
