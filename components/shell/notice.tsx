import type { ReactNode } from "react";
import { Phrase } from "./phrase";

/** 机の上に置いてある 1 枚の紙。ページが無いときや、開けなかったときに見せる */
export function Notice({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="notice">
      <h1><Phrase text={title} /></h1>
      <p><Phrase text={text} /></p>
      <div className="refill-row">{children}</div>
    </section>
  );
}
