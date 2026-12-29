"use client";

import { useEffect } from "react";

/** 枠ごとこわれたときの画面。globals.css は届かないので、ここだけで見た目を持つ */
const css = `
body { margin: 0; min-height: 100dvh; display: grid; place-items: center; background: #efe7d3; color: #23362f; font-family: "Hiragino Sans", "BIZ UDPGothic", "Yu Gothic UI", system-ui, sans-serif; }
main { box-sizing: border-box; width: min(92vw, 400px); padding: 26px 24px; border-radius: 3px; background: #fffdf6; box-shadow: 0 1px 2px rgb(60 35 5 / .35), 0 12px 26px -8px rgb(60 35 5 / .4); }
h1 { margin: 0; font-weight: 700; font-size: 21px; line-height: 1.45; }
p { margin: 10px 0 20px; font-size: 16px; line-height: 1.75; }
button { width: 100%; min-height: 50px; border: 0; border-radius: 8px; background: #1c4034; color: #fff; font: 600 16px/1 inherit; font-family: inherit; cursor: pointer; }
button:focus-visible { outline: 3px solid #2b5f93; outline-offset: 2px; }
`;

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <html lang="ja">
      <body>
        <title>うまく開けませんでした | すしぺろ</title>
        <style>{css}</style>
        <main>
          <h1>うまく開けませんでした</h1>
          <p>もう一度ひらくと、なおることがあります。</p>
          <button type="button" onClick={() => retry()}>もう一度ひらく</button>
        </main>
      </body>
    </html>
  );
}
