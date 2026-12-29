"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Ink } from "@/components/ink/ink";
import { observeSession } from "@/lib/firestore/sessions";
import { useAuth } from "@/lib/hooks/use-auth";
import { useMyProfile } from "@/lib/hooks/use-my-profile";
import { useSessions } from "@/lib/hooks/use-sessions";
import { Late } from "@/components/shell/late";
import { Phrase } from "@/components/shell/phrase";
import { PAPERS } from "@/lib/letters";
import { useUiStore } from "@/stores/ui";
import { otherOf, type Session } from "@/types/session";
import { Fold, Letters } from "./letters";
import { Notebook } from "./notebook";

/** メッセージの机。左に手紙、右に開いている交換ノート */
export function Desk({ sessionId, to }: { sessionId?: string; to?: string }) {
  const { user, loading } = useAuth();
  const { profile } = useMyProfile();
  const { sessions, ready } = useSessions(profile?.userId ?? null);
  const [open, setOpen] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    if (!sessionId || !user) return;
    setOpen(undefined);
    return observeSession(sessionId, setOpen);
  }, [sessionId, user]);

  // この人とのノートがもうあれば、それを開く。いま出したばかりのものは、サーバに届いてから
  const had = to ? sessions.find((s) => s.members.includes(to)) : undefined;
  const known = useRef<{ to: string; id: string } | null>(null);
  if (to && had && !had.pending) known.current = { to, id: had.id };
  const found = to && known.current?.to === to ? known.current.id : null;
  useEffect(() => {
    // 開いているものは同じなので、アドレスだけを直す
    if (found) window.history.replaceState(null, "", `/messenger/${found}`);
  }, [found]);

  if (loading) return null;
  if (!user) return <Blank kind="guest" />;
  if (!profile || !ready) return <Late />;
  const id = sessionId ?? found;
  const other = to ?? (open ? otherOf(open, profile.userId) : null);
  if (to === profile.userId) return <Blank kind="none" />;

  if (!id && !to) {
    return sessions.length ? (
      <div className="letters-page">
        <h1 className="sr-only">手紙</h1>
        <Letters list={sessions} me={profile} now={null} />
      </div>
    ) : <Blank kind="none" />;
  }
  return (
    <div className="messages">
      <aside><Letters list={sessions} me={profile} now={id ?? "new"} /></aside>
      {open === null ? (
        <Blank kind="lost" />
      ) : other ? (
        <Notebook key={other} sessionId={id} first={!id && had ? had.id : null} me={profile} to={other} members={open?.members ?? [profile.userId]} />
      ) : <Late />}
    </div>
  );
}

function Blank({ kind }: { kind: "guest" | "none" | "lost" }) {
  const openLogin = useUiStore((s) => s.openLogin);
  return (
    <div className="letters-blank">
      <div className="letter letter-sample" data-fresh aria-hidden style={{ "--front": PAPERS[2].css } as React.CSSProperties}>
        <Fold><span className="letter-to"><Ink text={kind === "lost" ? "……" : "きみへ"} hand={1003} size={31} line={44} /></span></Fold>
      </div>
      {kind === "guest" && (
        <>
          <p><Phrase text="会員どうしで、手紙をやりとりできます。黒板の書きこみを押して、名前からその人のページへ行くと、手紙を書けます。" /></p>
          <button type="button" className="btn btn-red btn-big" onClick={() => openLogin("手紙を書いたり、受け取ったりします。")}>ログインする</button>
        </>
      )}
      {kind === "none" && (
        <>
          <p><Phrase text="手紙はまだありません。黒板の書きこみを押して、名前からその人のページへ行くと、手紙を書けます。" /></p>
          <Link href="/" className="btn btn-dark btn-big">黒板を見にいく</Link>
        </>
      )}
      {kind === "lost" && (
        <>
          <p><Phrase text="この手紙は、もう捨てられたようです。" /></p>
          <Link href="/messenger" className="btn btn-dark btn-big">手紙の一覧へ</Link>
        </>
      )}
    </div>
  );
}
