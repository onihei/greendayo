"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/hooks/use-auth";
import { useSessions } from "@/lib/hooks/use-sessions";
import { unread } from "@/types/session";
import { BoardIcon, BookIcon, FlaskIcon, GameIcon, NoteIcon } from "./icons";

export function TabBar() {
  const path = usePathname();
  const { user } = useAuth();
  const { sessions } = useSessions(user?.uid ?? null);
  const letters = user ? sessions.filter((s) => unread(s, user.uid)).length : 0;
  const me = user ? `/profile/${user.uid}` : "/profile/me";
  const tabs = [
    { href: "/", label: "黒板", icon: <BoardIcon />, on: path === "/" },
    { href: "/messenger", label: "手紙", icon: <NoteIcon />, on: path.startsWith("/messenger"), count: letters },
    { href: "/games", label: "ゲーム", icon: <GameIcon />, on: path.startsWith("/games") },
    { href: "/lab", label: "ラボ", icon: <FlaskIcon />, on: path.startsWith("/lab") },
    { href: me, label: "プロフィール", icon: <BookIcon />, on: path.startsWith("/profile/me") || (!!user && path === me) },
  ];
  return (
    <nav className="tabs" aria-label="メニュー">
      {tabs.map((t) => (
        <Link key={t.label} href={t.href} aria-current={t.on ? "page" : undefined}>
          {t.icon}
          <span>{t.label}</span>
          {!!t.count && <b className="count" aria-label={`新しい手紙 ${t.count}通`}>{Math.min(99, t.count)}</b>}
        </Link>
      ))}
    </nav>
  );
}
