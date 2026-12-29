/** 書き直しの頼みかた。ask は AI への依頼文 */
export const TONES = {
  plain: { label: "", ask: "text は 120〜180 字で書いてください。" },
  short: { label: "もっと短く", ask: "text は 50〜80 字で、短く書いてください。" },
  funny: { label: "おもしろく", ask: "text は 120〜180 字で、読んだ人がくすっと笑うように書いてください。ふざけすぎず、本人の答えのおかしみを生かします。" },
  calm: { label: "まじめに", ask: "text は 120〜180 字で、仕事の知り合いに読まれてもよいくらい、落ち着いた調子で書いてください。" },
  other: { label: "べつの書き方", ask: "text は 120〜180 字で書いてください。" },
} as const;
export type Tone = keyof typeof TONES;
