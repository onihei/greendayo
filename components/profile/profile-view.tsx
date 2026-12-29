"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/hooks/use-auth";
import { useProfile } from "@/lib/hooks/use-profile";
import { Late } from "@/components/shell/late";
import { Notice } from "@/components/shell/notice";
import { useUiStore } from "@/stores/ui";
import { MyPage } from "./my-page";
import { OnBoard } from "./on-board";
import { ProfileSheet } from "./sheet";

export function ProfileView({ userId }: { userId: string }) {
  const { user, loading } = useAuth();
  const { profile, ready } = useProfile(userId);
  const openLogin = useUiStore((s) => s.openLogin);
  const router = useRouter();
  if (!ready || loading) return <Late />;
  if (!profile) {
    return (
      <Notice title="このページは、もうありません" text="その人が消したか、まだ書いていないようです。">
        <Link href="/" className="btn btn-dark btn-big">黒板へ</Link>
      </Notice>
    );
  }
  if (user?.uid === userId) return <MyPage key={userId} base={profile} member={profile} start={false} />;
  const letter = () => (user ? router.push(`/messenger/to/${userId}`) : openLogin(`${profile.nickname}さんに手紙を書くには、ログインが要ります。`));
  return (
    <div className="desk-page">
      <ProfileSheet p={profile} whose={profile.nickname} intro={{ text: profile.text ?? "" }}>
        <div className="refill-actions">
          <button type="button" className="btn btn-red btn-big" onClick={letter}>{profile.nickname}さんに手紙を書く</button>
        </div>
        <OnBoard userId={userId} />
      </ProfileSheet>
    </div>
  );
}
