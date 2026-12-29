# web-platform Specification

## Purpose
TBD - created by archiving change migrate-to-nextjs. Update Purpose after archive.

## Requirements

### Requirement: Next.js による単一プロセス配信

すしぺろの Web フロントエンドは Next.js 16 (App Router, TypeScript) で実装され、`pm2` で起動された 1 つの Node プロセスが UI と API Routes の両方を提供 SHALL する。Flutter Web ビルドおよび旧 `greendayo-server` プロセスは MUST 廃止される。

#### Scenario: ユーザーが susipero.com にアクセスする
- **WHEN** ブラウザが `https://susipero.com/` をリクエストする
- **THEN** nginx は `127.0.0.1:3100` の Next.js プロセスにリバースプロキシし、Next.js が React によりレンダリングされた HTML を返却する
- **AND** Flutter の CanvasKit/WASM 一式は配信されない

#### Scenario: 旧 Socket.IO エンドポイントへのアクセス
- **WHEN** クライアントが `/greendayo.io/` パスにアクセスする
- **THEN** nginx は当該 location ブロックを持たず 404 を返す
- **AND** サーバ側で Socket.IO サーバは起動していない

### Requirement: URL ファーストのルーティング

画面の選択は URL によってのみ決定 SHALL される。状態に基づいて画面スタックを再構築する旧 Navigator 2.0 reactive スタイルは MUST 採用しない。

#### Scenario: 画面と URL の対応
- **WHEN** ユーザーが以下のパスにアクセスする
- **THEN** それぞれ対応する画面が表示される
  - `/` → 黒板
  - `/messenger` → 手紙の一覧
  - `/messenger/{sessionId}` → 交換ノート
  - `/messenger/to/{userId}` → その人への、はじめの 1 通
  - `/profile/{userId}` → プロフィール帳 (自分のものなら直せる)
  - `/profile/me` → 未ログインの人のプロフィール帳
  - `/profile/me/edit` → アンケート
  - `/games` → ゲーム一覧 (外部ゲームへのリンク集)
  - `/lab` → ラボ一覧、`/lab/shuji` → 習字の時間

#### Scenario: ログインダイアログ
- **WHEN** 未ログイン状態でログインを促す UI を操作する
- **THEN** ログインダイアログがモーダルとして開く
- **AND** URL は変化しない

### Requirement: 未ログイン時の閲覧可能範囲

黒板 `/`、プロフィール `/profile/{userId}` `/profile/me`、ゲーム `/games`、ラボ `/lab` は未ログインでも閲覧 SHALL できる。みんなに見える書き込みは SHALL ログインを要する。

#### Scenario: 未ログインで掲示板を開く
- **WHEN** 未ログインのユーザーが `/` にアクセスする
- **THEN** みんなの書きこみが表示され、手もとでの試し書きができる
- **AND** 書く・消す・広げるは、自分の画面だけに効き、そのことが示される
- **AND** みんなの板に送ろうとしたときに、ログインの案内が出る

#### Scenario: 未ログインで紹介文を作る
- **WHEN** 未ログインのユーザーが `/profile/me` でアンケートに答える
- **THEN** 紹介文ができるところまで進める
- **AND** ログインすると、答えと紹介文がその人のプロフィールに残る

#### Scenario: 未ログインでメッセンジャーを開く
- **WHEN** 未ログインのユーザーが `/messenger` にアクセスする
- **THEN** ログインを促す案内とログインボタンが表示される
- **AND** リダイレクトは行われない

### Requirement: クライアント状態管理

サーバ状態 (Firestore) は `onSnapshot` を `useEffect` 内で直接購読 SHALL する。クライアント UI 状態 (ドロワー開閉等) は Zustand の単一ストアで保持 SHALL する。Riverpod 相当の Provider 階層は MUST 持ち込まない。

#### Scenario: Firestore 変更の反映
- **WHEN** 別クライアントから Firestore の `articles` に新規ドキュメントが追加される
- **THEN** `/` を表示中の全クライアントの画面に新記事が自動で表示される

### Requirement: 廃止対象

以下は新プラットフォームに MUST 移植されない。

- `lib/features/top/` 一式 (シェーダー、動画、ドーナツ Painter を含むランディングページ)
- `lib/shared/ui/` の Top 専用コンポーネント (`dot_image`, `flip_container`, `spiral_container`, `showy_button`, `footer`)
- `shaders/*.frag` および `flutter_shaders` 依存
- `assets/videos/` および Top 連動の画像アセット
- `flutter_native_splash` によるスプラッシュ
- Socket.IO 一式 (`socket_io_client`, `socket.io` サーバ)
- `greendayo-server/` プロセス全体

#### Scenario: 廃止コンポーネントへのアクセス
- **WHEN** リポジトリ内に上記廃止対象のディレクトリ・ファイルが残っている
- **THEN** それは Phase 5 のクリーンアップで削除されている

### Requirement: Firestore のルール

`firestore.rules` は、会員 (GitHub か X でログインした人) 以外の書きこみと、ほかの人の書いた中身の書きかえを MUST 許さない。手紙はやりとりする 2 人だけが読み書き SHALL できる。

#### Scenario: ルールの検査
- **WHEN** `node scripts/check-rules.mjs` を Firestore エミュレータに向けて実行する
- **THEN** 許す操作と断る操作のすべてが、思ったとおりになる
