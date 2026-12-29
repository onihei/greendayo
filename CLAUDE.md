@AGENTS.md

# CLAUDE.md

## プロジェクト概要

すしぺろ (susipero.com) - みんなで 1 枚の黒板に書く、会員サイト風の Web アプリ

- **黒板** (`/`): どこにでもチョークで書けて、だれでも消せる。写真だけはマグネットで貼る。足りなくなったら、だれでも板を広げられる
- **下タブのアプリ風 UI**: 黒板 / 手紙 / ゲーム / ラボ / プロフィール。見た目はぜんぶ「放課後の教室」にそろえる
- **アンケートに答えるだけで、AI が自己紹介文を書く** (`/profile/me`)

技術:

- フレームワーク: Next.js 16 (App Router) + TypeScript
- スタイル: Tailwind CSS v4 + `app/globals.css` (色は `:root` の変数)
- 描画: 黒板は自作の WebGL2 (`lib/board/engine/`)。ペンと筆の字は Canvas 2D (`lib/ink/`)
- 状態管理: Zustand (UI状態) + Firestore `onSnapshot` 直叩き (サーバ状態)
- 認証: Firebase Auth (GitHub / X ログイン)
- データベース: Cloud Firestore (ルールは `firestore.rules`)
- AI: Anthropic Claude (自己紹介文生成)
- ファイル配信: nginx が `/var/lib/susipero/uploads/` から直接配信
- ホスティング: さくらVPS / pm2 (port 3100) + nginx リバースプロキシ

手触りの数値とそのわけは `docs/feel.md`、素材の出どころと権利は `docs/assets.md`。**数値や素材を変えたら、そちらも直す。**

## ディレクトリ構造

```
.
├─ app/                          App Router (UI + API Routes)
│  ├─ layout.tsx                 ルート (フォント・メタデータ・AuthProvider・Shell)
│  ├─ page.tsx                   / 黒板。中身は Shell が持つ BoardStage が描く
│  ├─ error.tsx global-error.tsx not-found.tsx   開けなかったとき (components/shell/notice.tsx)
│  ├─ globals.css                色・紙・コルク・プロフ帳など、画面の部品
│  ├─ messenger/                 「手紙」のタブ。一覧 / [sessionId] 交換ノート / to/[userId] はじめの1通
│  ├─ profile/                   [userId] プロフィール帳 / me 未ログインのぶん / me/edit アンケート
│  ├─ games/ lab/                ゲーム・ラボの貼り紙。lab/shuji は「習字の時間」
│  ├─ storage/[...path]/         開発のときだけ。本番の /storage は nginx が返す
│  └─ api/
│     ├─ upload/                 POST: 写真を置く / DELETE [...path]: 捨てる (どちらも会員だけ)
│     └─ profile-text/           POST: Claude に紹介文を書かせて、書いたそばから送る
├─ components/
│  ├─ shell/                     どのページにもかかる枠 (教室札・名札・下タブ)、窓の光 daylight、コルク板 cork-board、待ちと電波の知らせ late left
│  ├─ board/                     黒板の画面。use-board が Firestore とエンジンをつなぐ
│  ├─ messenger/ profile/ games/ lab/ auth/
│  └─ ink/ink.tsx                ペンで書いた字を出す部品
├─ lib/
│  ├─ board/                     黒板。tuning.ts に手触りの数値
│  │  ├─ engine/                 WebGL2 の描画、指の操作、布の計算、光、音。shaders-things.ts と tray.ts は粉受け・写真・マグネット、
│  │  │                          shaders-wall.ts と wall.ts は壁と天井の物、haze.ts は消した跡のくもり
│  │  ├─ held.ts last.ts         まだみんなの板に届いていない、手もとの変更 / 前に見た板の広さと場所
│  │  ├─ glyphs.ts layout.ts hand.ts symbols.ts   書き順データ → その人の字。doodles.ts は絵文字の線画
│  │  └─ strokes.ts              手描きの線を文字列にする
│  ├─ ink/                       pen.ts ペンの字 / brush.ts 筆の字
│  ├─ profile/                   質問・下書き・紹介文の受け取り
│  ├─ server/member.ts           ID トークンの検証と、回数の制限
│  ├─ firestore/                 CRUD 関数群
│  ├─ daylight.ts clock.ts       黒板のほかのページに落ちる光 / いまの時刻 (開発中は変えられる)
│  ├─ pending.ts again.ts        サーバの返事を待っている書きこみ / 読めなかった絵の読み直し
│  ├─ letter-box.ts leave.ts     書きかけと、まだ届いていない手紙 / ログアウトと、端末に残るものの片付け
│  ├─ double-tap.ts              続けて触れた 2 度めの指で、入れかわったボタンを押さない
│  ├─ phrases.ts                 日本語の文に、折り返してよい所の印を入れる
│  ├─ hooks/                     useAuth, useMyProfile, useSessions, ...
│  └─ nickname.ts                共有ニックネーム (正本)
├─ stores/                       Zustand (auth, ui)
├─ types/                        Firestore モデル + from/to ヘルパー
├─ firestore.rules               Firestore のルール。公開はコンソールから手で行う
├─ scripts/                      素材を作る道具と check-rules.mjs
├─ docs/                         feel.md (手触り) / assets.md (出どころ)
├─ deploy/                       deploy.sh / nginx のリファレンス / CUTOVER.md
├─ public/                       strokes (書き順) / tex / voice / chalk / games / 規約と権利表記
└─ openspec/                     仕様駆動 change 管理
```

## 設計方針

### URL ファーストのルーティング

App Router のファイルベース。未ログインで開けるルート: `/`, `/profile/[id]`, `/profile/me`, `/games`, `/lab`, `/lab/shuji`。
黒板の canvas は `components/shell/shell.tsx` が持ち、ほかのタブに移っても片付けずに隠す (戻ったときに書き直さないため)。

### 黒板

- 文字は紙に書いて貼るのではなく、**板に直接書く**。貼るのは写真だけ
- 字はフォントではなく、書き順データを 1 画ずつ描く。人ごとの字のくせは `hand` (数) 1 つで決まる。絵文字は線画 (`doodles.ts`)。どちらにも無い字だけ、端末の字を写す
- 手ぶらで空いた所を触ると書きはじめ、チョークを持つと「触ると字、なぞると絵」。黒板消しはこすって消す
- 書いた本人だけが、自分の字を「直す」(中身・色・大きさ・場所) ことができる。ほかの人にできるのは、消すことと、もどすことだけ
- 消す・剥がすは、まず `goneAt` を付けてみんなの画面から隠し、6.4 秒後に消した人の端末が本当に捨てる。そのあいだは「もどす」が効く。ルールでも、印から 5 秒たたないと捨てられない
- 板 (`boards/main`) は 1 枚だけ。90cm (600px) きざみで広げられるが、ちぢめられない (広げた直後の「もどす」だけ別)
- 未ログインでも書けて消せる。ただし見えるのは自分だけで、`localStorage` の `susipero:held` に持つ。みんなの板 (`remote`) に、手もとの変更 (`held`) を重ねて描く。ログインして「みんなの黒板に残す」を押すと送る。勝手には送らない

### 状態管理

- **サーバ状態 (Firestore)**: `onSnapshot` を直接購読。TanStack Query 等のキャッシュ層は導入しない。
- **クライアント UI 状態**: Zustand 1 ストア (`stores/ui.ts`) で完結。
- **認証状態**: Zustand `stores/auth.ts` に `onAuthStateChanged` を流す。
- **電波が切れても失くさない**: Firestore は断らずにいつまでも待つので、書きこみは `track()` (`lib/pending.ts`) で包み、届くまで端末にも置く。`fromCache` で空の答えは、サーバの答えとみなさない。ページの移動は Next の `experimental.useOffline` が待たせる (`next dev` では効かない。本番ビルドで確かめる)
- **端末に置くもの** (`localStorage`): `susipero:held` 黒板の手もとの変更 / `susipero:last` 前に見た板 / `susipero:hinted` 声かけを見せたか / `susipero:profile` アンケートの答え (会員のぶんは `:mine`) / `susipero:letters` 書きかけの手紙 / `susipero:nickname` は下の共有ニックネーム
- **会員**とは、GitHub か X でログインした人だけ。`firestore.rules` の `member()` と `lib/server/member.ts` の `DOORS` が、それぞれ確かめる。片方だけ変えない

### Firestore モデル

- `types/{article,board,session,talk,profile}.ts` にプレーン TS 型と `fromXxxDoc` / `toXxxDoc` を持つ。`Timestamp` ⇄ `Date` の変換もここ。
- `lib/firestore/*.ts` は CRUD 関数群。クラスは作らない。

| コレクション | 中身 |
| --- | --- |
| `articles/{id}` | 黒板の書きこみ。`kind` が `text` (`content,color,size,wipes`) / `draw` (`strokes,height,wipes`) / `photo` (`src,ratio,angle,magnet`)。共通で `left,top,width,createdBy,createdAt,signature,hand`、消したら `goneAt` |
| `boards/main` | 板の広さと、広げた記録 `adds`、消した跡のくもり `smears` (`p` は黒板消しの通った道、`c` は粉の色) |
| `profiles/{uid}` | アンケートの答え、紹介文 `text`、ひとこと `short`、字の種 `hand` |
| `sessions/{id}` | 2 人の交換ノート。`members,updatedAt,last,seen`。手紙は `talks/{id}` |

- `kind` の無い `articles` は旧サイトのもの。`types/article.ts` が読みかえる (`<img>` の文字列は写真になる)
- 項目や大きさの上限を変えるときは、`firestore.rules` と `types/` を**いっしょに**直し、`node scripts/check-rules.mjs` で確かめる
- Firestore を使うのは、このアプリだけ。Firebase Auth は姉妹アプリ yomipoyo のログインと共用なので、ログイン方法や会員は、向こうも見てから変える

### ファイルアップロード

- クライアント: Canvas で縮めて JPEG にし、ID トークンを付けて `POST /api/upload` (`kind`: `bbs` か `profile`)
- サーバ: 会員か、JPEG か、3MB・4096px までかを確かめ、名前と置き場所はサーバが決めて `/var/lib/susipero/uploads/` に保存。1 人 10 分 40 枚・1 日 150 枚、全体で 1 日 2000 枚まで。ディスクの空きが 1GB を切ったら受け取らない
- 配信: nginx が `/storage/*` を直接配信 (Next.js を経由しない)。`safeJoin` でパストラバーサル防止

### AI 自己紹介

- `POST /api/profile-text` (Node Runtime) が Anthropic SDK で `claude-opus-5-6` を呼び、1 行目に黒板用のひとこと、2 行目から紹介文を逐次送る
- 答えの「ひみつ」は、文字列 `SECRET` (`types/profile.ts`) で残す。`null` は「まだ聞いていない」
- 会員の答えは 1 問ごとに保存する。紹介文は「これで決まり」を押すまで、端末にだけ置く
- 未ログインでも使える。回数は会員 10 分 15 回、未ログインは回線ごとに 1 時間 6 回・全体で 1 日 100 回、合わせて 1 日 500 回まで
- `CLAUDE_API_KEY` はサーバ環境変数のみ、クライアントに露出しない

## 開発

```bash
npm install
npm run dev          # http://localhost:3000
npm run build        # standalone ビルド (.next/standalone)
npm run start        # node .next/standalone/server.js (要 PORT 等の env)

npx tsc --noEmit                 # 型チェック
node scripts/check-rules.mjs     # Firestore のルールの検査 (エミュレータが要る)
```

**`npm run dev` は、そのままだと本番の Firestore につながる。** 書いて試すときは、エミュレータを使う:

```bash
firebase emulators:start --only auth,firestore --project demo-susipero   # Auth 9095 / Firestore 8085
NEXT_PUBLIC_FIREBASE_EMULATOR=127.0.0.1 NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-susipero npm run dev
```

このとき、アドレスに `?as=きぬ` を付けるか、ブラウザのコンソールで `await __login("きぬ")` とすると、その名前の会員になる。
開発中は、どのページも `?h=15.5&m=1` で時刻と月を変えられ、`window.__board` で黒板の中の状態が見られる。

パッケージマネージャは **npm に統一**。正本のロックファイルは `package-lock.json`
のみで、`deploy/deploy.sh` も `npm ci` を叩く。`pnpm-lock.yaml` / `pnpm-workspace.yaml`
は追加しないこと (両方あると片方だけ更新されて腐る)。

`.env.local` の中身は `.env.local.example` を参照。Firebase Web 設定 + `CLAUDE_API_KEY` + `SUSIPERO_UPLOADS_DIR=./uploads-dev`。

## デプロイ

```bash
bash deploy/deploy.sh
```

- ローカルで `npm ci && npm run build` (standalone)
- `.next/standalone/` + `.next/static/` + `public/` を rsync で `susipero:/home/onihei/susipero/`
- ssh で `pm2 restart susipero || pm2 start server.js --name susipero`
- nginx は触らない (一度切替済み、`/storage/` alias + `/` proxy to :3100 + `/greendayo.io/` 削除済み)

Firestore のルールは `deploy.sh` では公開されない。`firestore.rules` を直したら、アプリを出した**あとで**、
Firebase コンソールの Firestore → ルールに貼って公開する。

VPS の `.env.production` (port 3100, Firebase 設定, CLAUDE_API_KEY, SUSIPERO_UPLOADS_DIR=/var/lib/susipero/uploads) は rsync 除外で温存される。

詳細・ロールバック手順は `deploy/CUTOVER.md`。

## 重要な制約

- 既存アップロード済みファイルの URL (`/storage/{path}`) を必ず維持する
- ポート 3100 (3000 は VPS 上の他アプリ `battlechat.io` で使用中)
- nginx 設定は VPS 上の `/etc/nginx/nginx.conf` に直接書かれている (sites-enabled は使われていない)。複数アプリ (nasbi/kaeru/sumomo/fx/kinoko/battlechat) と同居しているので変更時はサージカルに

## Shared Nickname (across subdir games)

`lib/nickname.ts` がサブディレクトリゲーム (nasbi / kaeru / sumomo) との共有
ニックネーム規約の **正本 (canonical)**。各ゲームへは手でコピー展開する。
規約は `AGENTS.md` の「Shared Nickname Convention」を参照。仕様変更は
greendayo を最初に更新する。
