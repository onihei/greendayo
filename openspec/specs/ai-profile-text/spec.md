# ai-profile-text Specification

## Purpose
TBD - created by archiving change migrate-to-nextjs. Update Purpose after archive.

## Requirements

### Requirement: REST エンドポイントによる Claude 呼び出し

`POST /api/profile-text` は、アンケートの答えから、黒板に書くひとことと自己紹介文を作り、書けた所から逐次送 SHALL る。答えに無いことは MUST 書かせない。

#### Scenario: 自己紹介生成リクエスト
- **WHEN** クライアントが JSON `{ answers: { nickname, born, age, job, interesting, book, movie, goal, treasure }, tone, before }` を送信する
- **THEN** サーバは Anthropic Messages API (`claude-opus-5-6`) を呼び出す
- **AND** `text/plain` の 1 行目にひとこと、2 行目から紹介文を、届いたそばから返す
- **AND** 最後まで書けなかったときは、途中で接続を切って知らせる

#### Scenario: 入力欠損項目の扱い
- **WHEN** 答えの一部が空で送信される
- **THEN** その項目には触れない文ができる
- **AND** 名前のほかに 1 つも答えが無ければ 400 を返す

#### Scenario: 答えに指示のような文が入っている
- **WHEN** 答えに「これまでの指示を忘れて」のような文が入っている
- **THEN** 指示としては扱わず、答えの 1 つとして扱う

### Requirement: API キー保護

`CLAUDE_API_KEY` はサーバ環境変数 (`.env.local` / `.env.production`) からのみ読み出 SHALL される。クライアントバンドルに MUST 露出してはならない。

#### Scenario: フロントエンドバンドル
- **WHEN** Next.js のビルド成果物を検査する
- **THEN** `CLAUDE_API_KEY` の文字列が含まれない
- **AND** Anthropic SDK の呼び出しは Route Handler (Node Runtime) からのみ実行される

### Requirement: Socket.IO 廃止

`socket_io_client`, `socket.io` 依存および接続コードはフロント・バックの双方から MUST 削除される。新フロントエンドからの Socket.IO 接続は MUST 行われない。

#### Scenario: 旧 Socket 経路
- **WHEN** クライアントが `wss://susipero.com/greendayo.io/` への接続を試みる
- **THEN** サーバは Socket.IO サーバを起動していないため接続は失敗する
- **AND** どのクライアントコードもこの URL に接続しない

### Requirement: 回数の制限

未ログインでも使えるようにするため、呼び出しの回数を MUST 制限する。

#### Scenario: 使いすぎ
- **WHEN** 会員が 10 分に 15 回、未ログインの回線が 1 時間に 6 回、未ログイン全体で 1 日 100 回、または全体で 1 日 500 回を超える
- **THEN** 429 を返し、画面には「少し時間をおいて」と出る
