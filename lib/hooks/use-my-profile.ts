"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "@/stores/auth";
import { observeMine } from "@/lib/firestore/profiles";
import type { Profile } from "@/types/profile";

/** 読みこみに失敗したときに、やり直すまでの秒 */
const AGAIN = [2, 5, 15, 40];

/** 会員なら、そのプロフィール。loading のあいだは、会員かどうかもまだ分からないか、会員だがまだ読めていない */
export function useMyProfile(): { profile: Profile | null; loading: boolean } {
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    setProfile((p) => (p?.userId === user?.uid ? p : null));
    setLoading(!!user);
    if (!user) return;
    let stop = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    let n = 0;
    const start = () => {
      stop = observeMine(user, (p) => {
        n = 0;
        setProfile(p);
        setLoading(false);
      }, (e) => {
        console.error(e);
        stop();
        timer = setTimeout(start, AGAIN[Math.min(n++, AGAIN.length - 1)] * 1000);
      });
    };
    start();
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [user, authLoading]);

  return { profile, loading };
}
