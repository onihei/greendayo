# ai-profile-text

## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: 回数の制限

未ログインでも使えるようにするため、呼び出しの回数を MUST 制限する。

#### Scenario: 使いすぎ
- **WHEN** 会員が 10 分に 15 回、未ログインの回線が 1 時間に 6 回、未ログイン全体で 1 日 100 回、または全体で 1 日 500 回を超える
- **THEN** 429 を返し、画面には「少し時間をおいて」と出る
