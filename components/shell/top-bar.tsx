"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { leave } from "@/lib/leave";
import { useAuth } from "@/lib/hooks/use-auth";
import { useMyProfile } from "@/lib/hooks/use-my-profile";
import { useUiStore } from "@/stores/ui";
import { SpeakerIcon } from "./icons";

/** 左に教室札、右に名札。黒板の上では壁にかかって見える */
export function TopBar({ onBoard, noisy }: { onBoard: boolean; noisy: boolean }) {
  const { user, loading } = useAuth();
  const { profile } = useMyProfile();
  const openLogin = useUiStore((s) => s.openLogin);
  const sound = useUiStore((s) => s.sound);
  const setSound = useUiStore((s) => s.setSound);
  const setAsked = useUiStore((s) => s.setAsked);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("pointerdown", off);
    addEventListener("keydown", esc);
    return () => {
      removeEventListener("pointerdown", off);
      removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <header className="topbar" data-board={onBoard || undefined}>
      <Link href="/" className="roomsign" aria-label="すしぺろ 黒板へ">
        <span>すしぺろ</span>
      </Link>
      <div className="flex items-center gap-2">
        {noisy && (
          <button type="button" className="knob" aria-pressed={sound} aria-label={sound ? "音を消す" : "音を出す"} title={sound ? "音を消す" : "音を出す"} onClick={() => setSound(!sound)}>
            <SpeakerIcon on={sound} />
          </button>
        )}
        {loading ? null : user ? (
          <div ref={menu} className="relative">
            <button type="button" className="nametag" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}>
              <span>{profile?.nickname ?? user.displayName ?? "…"}</span>
            </button>
            {open && (
              <div role="menu" className="slip pop absolute right-0 top-[calc(100%+8px)] w-52 p-1.5" onClick={() => setOpen(false)}>
                <Link role="menuitem" className="row" href={`/profile/${user.uid}`}>自分のプロフィール</Link>
                <button role="menuitem" type="button" className="row" onClick={() => { setAsked(true); router.push(`/profile/${user.uid}`); }}>アンケートに答える</button>
                <button role="menuitem" type="button" className="row" onClick={() => void leave()}>ログアウト</button>
              </div>
            )}
          </div>
        ) : (
          <button type="button" className="nametag" onClick={() => openLogin()}>
            <span>ログイン</span>
          </button>
        )}
      </div>
    </header>
  );
}
