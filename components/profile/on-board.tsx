"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Ink } from "@/components/ink/ink";
import { ago } from "@/lib/ago";
import { decodeInks } from "@/lib/board/strokes";
import { observeArticlesBy } from "@/lib/firestore/articles";
import { chalked } from "@/lib/ink/pen";
import { useUiStore } from "@/stores/ui";
import { articleLabel, type Article, type ChalkColor } from "@/types/article";

const CHALK_CSS: Record<ChalkColor, string> = { white: "#f7f4ea", yellow: "#f4d04e", pink: "#f3969e", blue: "#8fc7ee", green: "#b0e08e" };
const SHOWN = 4;

/** その人が黒板に書いて、いまも残っているもの。押すと、黒板のその場所へ行く */
export function OnBoard({ userId }: { userId: string }) {
  const [list, setList] = useState<Article[]>([]);
  const setSeek = useUiStore((s) => s.setSeek);
  const router = useRouter();
  useEffect(() => observeArticlesBy(userId, setList), [userId]);
  if (!list.length) return null;
  return (
    <section className="onboard" aria-label="黒板に残っているもの">
      <h3>いま黒板に残っているもの</h3>
      <ul>
        {list.slice(0, SHOWN).map((a) => (
          <li key={a.id}>
            <button type="button" className="strip" onClick={() => { setSeek(a.id); router.push("/"); }} aria-label={`${articleLabel(a)}を黒板で見る`}>
              {a.kind === "text" && <Ink text={a.content.replace(/\s+/g, " ")} hand={a.hand} size={22} fit={15} line={30} salt={a.id} color={CHALK_CSS[a.color]} chalk />}
              {a.kind === "draw" && <Drawing a={a} />}
              {a.kind === "photo" && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.src} alt="" loading="lazy" />
              )}
              <small>{ago(a.createdAt)}</small>
            </button>
          </li>
        ))}
      </ul>
      {list.length > SHOWN && <p>ほかに{list.length - SHOWN}件</p>}
    </section>
  );
}

/** 黒板の絵を、小さく描き直す */
function Drawing({ a }: { a: Extract<Article, { kind: "draw" }> }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const h = 40, w = Math.round(Math.min(150, Math.max(40, (h * a.width) / Math.max(1, a.height))));
  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1), g = c.getContext("2d")!;
    c.width = w * dpr;
    c.height = h * dpr;
    const k = Math.min((w - 6) / a.width, (h - 6) / a.height);
    g.setTransform(k * dpr, 0, 0, k * dpr, ((w - a.width * k) / 2) * dpr, ((h - a.height * k) / 2) * dpr);
    g.lineCap = g.lineJoin = "round";
    // 縮めても、線は読める太さに
    g.lineWidth = 1.7 / k;
    for (const l of decodeInks(a.strokes)) {
      g.strokeStyle = Object.values(CHALK_CSS)[l.color];
      g.beginPath();
      for (let i = 0; i < l.pts.length; i += 4) g.lineTo(l.pts[i], l.pts[i + 1]);
      g.stroke();
    }
    chalked(g, dpr);
  }, [a, w]);
  return <canvas ref={cv} style={{ width: w, height: h }} aria-hidden />;
}
