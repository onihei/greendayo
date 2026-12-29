import Link from "next/link";
import { Pin } from "@/components/games/posters";
import { CorkBoard } from "@/components/shell/cork-board";
import { Phrase } from "@/components/shell/phrase";
import { LAB_ITEMS } from "@/lib/lab";

export const metadata = { title: "ラボ", description: "ゲームではない、つくりかけの実験室。" };

const TILT = ["-0.7deg", "0.9deg"], PINS = ["#2b6fa8", "#c8372d"];

export default function LabPage() {
  return (
    <CorkBoard title="ラボ">
      <ul className="posters posters-lab">
        {LAB_ITEMS.map((it, i) => {
          const inside = it.url.startsWith("/");
          const body = (
            <>
              <Pin color={PINS[i % PINS.length]} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/games/${it.id}.webp`} width={800} height={420} alt="" loading="lazy" style={{ background: it.tone }} />
              <span className="poster-text">
                <strong><Phrase text={it.title} /></strong>
                <em><Phrase text={it.subtitle} /></em>
                <span><Phrase text={it.description} /></span>
              </span>
            </>
          );
          const look = { className: "poster", style: { "--tilt": TILT[i % 2], "--swing": i % 2 ? "-1deg" : "1deg" } as React.CSSProperties };
          return (
            <li key={it.id} className="poster-top">
              {inside ? <Link href={it.url} {...look}>{body}</Link> : <a href={it.url} target={it.id} rel="noopener" {...look}>{body}</a>}
            </li>
          );
        })}
      </ul>
    </CorkBoard>
  );
}
