"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import clsx from "clsx";
import { Ink } from "@/components/ink/ink";
import { ago } from "@/lib/ago";
import { handSeed } from "@/lib/board/hand";
import { hash, rng } from "@/lib/board/random";
import { useProfile } from "@/lib/hooks/use-profile";
import { paperOf } from "@/lib/letters";
import { synth } from "@/lib/sound";
import type { Profile } from "@/types/profile";
import { otherOf, unread, type Session } from "@/types/session";

const handOf = (p: Profile | null, id: string) => p?.hand ?? handSeed(id);

/** 折った手紙の先が、差しこんだ口から抜けるまでの長さ (px)。ここまで引くと開く */
const SLOT = 32;
/** 開いて見せてから、ノートへ移るまでの秒 */
const UNFOLD = 0.24;

/** 折った手紙を、先をつまんで左へ引いて開く。引いた長さだけ紙が浮いて、口から先が抜ける */
function usePull(fresh: boolean, href: string) {
  const router = useRouter();
  const at = useRef<{ id: number; x: number; y: number; w: number; d: number; on: boolean } | null>(null);
  const [opening, setOpening] = useState(false);
  const pulled = useRef(false);
  if (!fresh) return { opening: false, props: {} };
  const put = (e: PointerEvent<HTMLElement>, d: number, on: boolean) => {
    const el = e.currentTarget;
    el.style.setProperty("--pull", String(Math.min(1.4, d / SLOT)));
    el.style.setProperty("--squeeze", String(d / Math.max(120, at.current?.w ?? 340)));
    el.toggleAttribute("data-pull", on);
  };
  const end = (e: PointerEvent<HTMLElement>) => {
    const g = at.current;
    if (!g || e.pointerId !== g.id) return;
    const open = g.on && g.d >= SLOT && e.type === "pointerup";
    if (g.on && !open) synth.tap(0.25);
    put(e, open ? g.d : 0, false);
    at.current = null;
    if (!open) return;
    setOpening(true);
    synth.flap();
    setTimeout(() => router.push(href), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : UNFOLD * 1000);
  };
  return {
    opening,
    props: {
      draggable: false,
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        pulled.current = false;
        if (e.button || opening) return;
        at.current = { id: e.pointerId, x: e.clientX, y: e.clientY, w: e.currentTarget.offsetWidth, d: 0, on: false };
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const g = at.current;
        if (!g || e.pointerId !== g.id) return;
        const dx = g.x - e.clientX;
        if (!g.on) {
          if (Math.hypot(dx, e.clientY - g.y) < 6) return;
          // 縦に送りたいのか、引きたいのか
          if (dx < Math.abs(e.clientY - g.y)) return void (at.current = null);
          g.on = pulled.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        const before = g.d;
        // 先が抜けたあとは、折り目が引きとめるので、少ししか伸びない
        g.d = Math.max(0, dx <= SLOT ? dx : SLOT + (dx - SLOT) * 0.18);
        if (before < SLOT && g.d >= SLOT) synth.flap();
        put(e, g.d, true);
      },
      onPointerUp: end,
      onPointerCancel: end,
      // 引いたあとに来るクリックでは、開かない
      onClickCapture: (e: { preventDefault: () => void }) => {
        if (pulled.current) e.preventDefault();
      },
    },
  };
}

/** 机の上の手紙。届いたばかりのものは折りたたまれていて、読んだものは開いて置いてある */
export function Letters({ list, me, now }: { list: Session[]; me: Profile; now: string | null }) {
  return (
    <ul className={clsx("letters", now && "letters-side")}>
      {list.map((s) => (
        <li key={s.id}>
          <Letter s={s} me={me} on={s.id === now} />
        </li>
      ))}
    </ul>
  );
}

function Letter({ s, me, on }: { s: Session; me: Profile; on: boolean }) {
  const id = otherOf(s, me.userId) ?? "";
  const { profile: you, ready } = useProfile(id);
  const paper = paperOf(id);
  const fresh = unread(s, me.userId);
  const r = rng(hash(`letter${s.id}`));
  const tilt = (r() - 0.5) * 2.2;
  const name = you?.nickname ?? (ready ? "いなくなった人" : "");
  const hand = handOf(you, id);
  const mine = s.last?.sender === me.userId;
  const words = s.last?.text ?? "";
  const href = `/messenger/${s.id}`;
  const { opening, props } = usePull(fresh, href);
  return (
    <Link
      {...props}
      href={href}
      className="letter"
      data-open={opening || undefined}
      data-fresh={fresh || undefined}
      data-on={on || undefined}
      style={{ rotate: `${tilt.toFixed(2)}deg`, "--front": paper.css } as React.CSSProperties}
      aria-label={`${name}さんとの手紙。${fresh ? "新しい手紙があります。" : ""}${words}`}
      aria-current={on ? "page" : undefined}
    >
      {fresh ? (
        <Fold pull={hand}>
          <span className="letter-to"><Ink text={`${me.nickname}へ`} hand={hand} size={29} fit={17} line={40} salt="to" /></span>
          <span className="letter-from"><Ink text={`${name}より`} hand={hand} size={18} fit={13} line={26} salt="from" /></span>
        </Fold>
      ) : (
        <>
          <Face p={you} />
          <span className="letter-name"><Ink text={name || " "} hand={hand} size={23} fit={16} line={32} salt="name" /></span>
          <span className="letter-last">{words && <Ink text={words} hand={mine ? handOf(me, me.userId) : hand} size={17} line={27} salt="last" />}</span>
        </>
      )}
      <time dateTime={s.updatedAt.toISOString()}>{ago(s.updatedAt)}</time>
    </Link>
  );
}

/**
 * 細長く折った紙を半分に折り返し、とがらせた先を、反対のはしの斜めの口に差しこんだ手紙。
 * 下から順に、紙の右半分 (letter の地)、折り返した左半分 (front)、斜めの口 (flap)。
 * pull は「ひっぱる」と書いた人の字。見本の手紙には書かない
 */
export const Fold = ({ pull, children }: { pull?: number; children: ReactNode }) => (
  <>
    <span className="fold-front">
      <i aria-hidden />
      {children}
      {pull !== undefined && <span className="fold-pull" aria-hidden><Ink text="← ひっぱる" hand={pull} size={13.5} line={17} salt="pull" align="right" /></span>}
    </span>
    <i className="fold-flap" aria-hidden><i /></i>
  </>
);

export function Face({ p }: { p: Profile | null }) {
  return (
    <span className="face">
      {p?.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.photoUrl} alt="" referrerPolicy="no-referrer" />
      ) : (
        <Ink text={[...(p?.nickname || "？")][0]} hand={handOf(p, p?.userId ?? "")} size={24} line={34} salt="face" align="center" />
      )}
    </span>
  );
}
