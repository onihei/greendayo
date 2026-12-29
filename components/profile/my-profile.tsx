"use client";

import { useEffect, useState } from "react";
import { Late } from "@/components/shell/late";
import { useAuth } from "@/lib/hooks/use-auth";
import { useMyProfile } from "@/lib/hooks/use-my-profile";
import { guestProfile } from "@/lib/profile/draft";
import type { Profile } from "@/types/profile";
import { MyPage } from "./my-page";

/** 自分のプロフィール帳を開く。ログインすると、同じ紙のまま会員のページになる (書いたものは MyPage が引き継ぐ) */
export function MyProfile({ start }: { start: boolean }) {
  const { user, loading } = useAuth();
  const { profile } = useMyProfile();
  const [guest, setGuest] = useState<Profile | null>(null);
  const id = profile?.userId;

  useEffect(() => {
    if (!loading && !user) setGuest(guestProfile());
  }, [loading, user]);
  useEffect(() => {
    // 見ているものは同じなので、アドレスだけを自分のページのものにする
    if (id && !start) window.history.replaceState(null, "", `/profile/${id}`);
  }, [id, start]);

  if (loading) return null;
  if (profile) return <MyPage key={profile.userId} base={profile} member={profile} start={start} />;
  // ログインした直後、会員のページを読みこむまでは、書いていた紙をそのまま見せておく
  if (guest) return <MyPage key="guest" base={guest} member={null} start={start && !user} />;
  return <Late />;
}
