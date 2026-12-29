# web-platform

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Firestore スキーマ互換

**Reason**: 旧 Flutter 版は動いておらず、黒板に要る情報 (字の種・消した跡・板の広さ) を持てないため。
**Migration**: `types/article.ts` が旧データを読みかえる。書きこみは新しい形だけで行う。

## ADDED Requirements

### Requirement: Firestore のルール

`firestore.rules` は、会員 (GitHub か X でログインした人) 以外の書きこみと、ほかの人の書いた中身の書きかえを MUST 許さない。手紙はやりとりする 2 人だけが読み書き SHALL できる。

#### Scenario: ルールの検査
- **WHEN** `node scripts/check-rules.mjs` を Firestore エミュレータに向けて実行する
- **THEN** 許す操作と断る操作のすべてが、思ったとおりになる
