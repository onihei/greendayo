# file-storage Specification

## Purpose
TBD - created by archiving change migrate-to-nextjs. Update Purpose after archive.

## Requirements

### Requirement: 永続ディレクトリへの保存

アップロードファイルは VPS 上の `/var/lib/susipero/uploads/` に保存 SHALL される。Next.js プロセスが書き込み、nginx が直接配信 SHALL する。デプロイ対象パスの外に置くことで `rsync --delete` で MUST 消去されないことを保証する。

#### Scenario: VPS 初期セットアップ
- **WHEN** VPS のセットアップを実施する
- **THEN** `/var/lib/susipero/uploads/` ディレクトリが存在する
- **AND** 所有者は Next.js を実行するユーザー (`onihei`) である

#### Scenario: 既存ファイルの移行
- **WHEN** 旧 `greendayo-server/uploads/` の内容を `/var/lib/susipero/uploads/` に `mv` する
- **THEN** Firestore に保存済みの `/storage/...` URL は書き換えなしで引き続き 200 を返す

### Requirement: アップロード API

`POST /api/upload` は、会員から送られた JPEG だけを保存 SHALL する。置き場所とファイル名はサーバが MUST 決める。3MB か 4096px を超えるものは MUST 拒否される。

#### Scenario: ファイルアップロード
- **WHEN** 会員が ID トークンを付けて `multipart/form-data` を送信する (フィールド: `file`, `kind`)
- **THEN** `kind` が `bbs` なら `bbs/photo/{名前}.jpg`、`profile` なら `profile/{uid}/{名前}.jpg` に保存される
- **AND** 名前は毎回変わる
- **AND** レスポンス JSON は `{ "url": "/storage/{path}" }` を返す

#### Scenario: 上限超過
- **WHEN** クライアントが 3MB、または縦か横が 4096px を超える写真を送信する
- **THEN** API は 413 を返し、ファイルは保存されない

#### Scenario: 会員でない・JPEG でない
- **WHEN** ID トークンが無い、または確かめられない / 中身が JPEG でない
- **THEN** それぞれ 401 / 415 を返し、ファイルは保存されない

#### Scenario: 送りすぎ
- **WHEN** 1 人が 10 分に 40 枚か 1 日に 150 枚、または全体で 1 日に 2000 枚を超えて送る
- **THEN** API は 429 を返し、ファイルは保存されない

#### Scenario: 置き場所が足りない
- **WHEN** 保存先の空きが 1GB を切っている
- **THEN** API は 507 を返し、ファイルは保存されない

### Requirement: 削除 API

`DELETE /api/upload/{path}` は、黒板の写真なら会員だれでも、プロフィールの写真なら本人だけが削除 SHALL できる。

#### Scenario: ファイル削除
- **WHEN** 会員が `DELETE /api/upload/bbs/photo/abc.jpg` を呼び出す
- **THEN** ファイルと、あれば同名の `.meta.json` が削除される
- **AND** レスポンス JSON は `{ "deleted": "bbs/photo/abc.jpg" }` を返す

#### Scenario: ほかの人のプロフィールの写真
- **WHEN** 会員が、ほかの人の `profile/{uid}/...` に DELETE を発行する
- **THEN** API は 403 を返す

#### Scenario: 存在しないファイルの削除
- **WHEN** クライアントが存在しないパスに DELETE を発行する
- **THEN** API は 404 を返す

### Requirement: nginx による直接配信

`/storage/*` パスは nginx が `/var/lib/susipero/uploads/` から直接配信 SHALL する。Next.js プロセスを MUST 経由しない。

#### Scenario: ファイル取得
- **WHEN** クライアントが `GET /storage/users/abc/photo` を発行する
- **THEN** nginx は `/var/lib/susipero/uploads/users/abc/photo` をそのまま返す
- **AND** `Cache-Control: public, immutable` および `expires max` ヘッダが付与される
- **AND** Next.js プロセスはこのリクエストを受け取らない

#### Scenario: 存在しないファイルの取得
- **WHEN** クライアントが存在しないパスに GET を発行する
- **THEN** nginx は 404 を返す
