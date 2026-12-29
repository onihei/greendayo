import { Fragment } from "react";
import { phrases } from "@/lib/phrases";

/** ここまでの長さの語は、途中で折らない。これより長い語は、せまい所に入りきらないかもしれないので、折れるままにしておく */
const SHORT = 9;

/**
 * 言葉の切れ目でだけ折り返す文。日本語を言葉の途中で折らない指定 (auto-phrase) が、まだ効かないブラウザがあるため。
 * 切れ目は lib/phrases.ts が見つける。文に | を入れておくと、その所だけで折る。
 * Safari の keep-all は、かっこの内がわや「、」の手前でも折ってしまうので、語を 1 つずつ包む
 */
export const Phrase = ({ text }: { text: string }) => (
  <span className="phrase">
    {(text.includes("|") ? text : phrases(text)).split("|").map((s, i) => <Fragment key={i}>{i > 0 && <wbr />}{s.length > SHORT ? s : <span>{s}</span>}</Fragment>)}
  </span>
);
