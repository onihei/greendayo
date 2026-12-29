"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { BoardStage } from "@/components/board/board-stage";
import { useKeyboard } from "@/components/board/use-keyboard";
import { LoginDialog } from "@/components/auth/login-dialog";
import { mendImages } from "@/lib/again";
import { guardDoubleTap } from "@/lib/double-tap";
import { readySound, wireSound } from "@/lib/sound";
import { Daylight, GroundLight, useRoom } from "./daylight";
import { Offline } from "./late";
import { SmallPrint } from "./small-print";
import { TabBar } from "./tab-bar";
import { TopBar } from "./top-bar";

/** どのページにもかかる枠。黒板は、別のタブを見ているあいだも片付けずに隠しておく */
export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const onBoard = path === "/";
  const place = path.startsWith("/games") ? "cork" : path.startsWith("/lab") ? "lab" : "desk";
  const chat = /^\/messenger\/./.test(path);
  const [opened, setOpened] = useState(onBoard);
  const kb = useKeyboard();
  const noisy = onBoard || path.startsWith("/profile") || path.startsWith("/messenger");
  useEffect(wireSound, []);
  useEffect(guardDoubleTap, []);
  useEffect(mendImages, []);
  useEffect(() => {
    if (noisy) readySound();
  }, [noisy]);
  useRoom(onBoard ? "board" : place);
  // キーボードが出ているあいだは下タブをしまい、入力欄をキーボードのすぐ上に置く
  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-kb", kb.height > 0);
    root.style.setProperty("--kb", `${kb.below}px`);
  }, [kb]);
  useEffect(() => {
    if (onBoard) setOpened(true);
  }, [onBoard]);
  return (
    <>
      <TopBar onBoard={onBoard} noisy={noisy} />
      {opened && <BoardStage active={onBoard} />}
      {!onBoard && (
        <main className="page" data-place={place} data-chat={chat || undefined}>
          <GroundLight />
          {children}
          {!chat && path !== "/lab/shuji" && <SmallPrint pinned={place !== "desk"} />}
          <Daylight />
        </main>
      )}
      <TabBar />
      <Offline />
      <LoginDialog />
    </>
  );
}
