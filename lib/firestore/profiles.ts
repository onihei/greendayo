import { doc, getDoc, onSnapshot, setDoc, type Unsubscribe } from "firebase/firestore";
import type { User } from "firebase/auth";
import { guestHand } from "@/lib/board/guest";
import { db } from "@/lib/firebase";
import { track } from "@/lib/pending";
import { fromProfileDoc, toProfileDoc, type Profile } from "@/types/profile";

const profileRef = (userId: string) => doc(db, "profiles", userId);

export async function getProfile(userId: string): Promise<Profile | null> {
  const snap = await getDoc(profileRef(userId));
  if (!snap.exists()) return null;
  return fromProfileDoc(snap);
}

export function observeProfile(
  userId: string,
  onChange: (profile: Profile | null) => void,
  onError?: (e: unknown) => void,
): Unsubscribe {
  let was = "";
  return onSnapshot(
    profileRef(userId),
    { includeMetadataChanges: true },
    (snap) => {
      // つながらないあいだの「無い」は、サーバの答えではない
      if (!snap.exists() && snap.metadata.fromCache) return;
      const p = snap.exists() ? fromProfileDoc(snap) : null, now = JSON.stringify(p);
      if (now === was) return;
      was = now;
      onChange(p);
    },
    (err) => onError?.(err),
  );
}

export async function saveProfile(profile: Profile): Promise<void> {
  await track(setDoc(profileRef(profile.userId), toProfileDoc(profile)));
}

/**
 * 自分のプロフィールを見張る。はじめて来た会員のぶんは、ここで作る。
 * つながらないあいだは onChange を呼ばずに待ち、つながったら続きから動く (Firestore がやり直す)。
 */
export function observeMine(user: User, onChange: (p: Profile) => void, onError: (e: unknown) => void): Unsubscribe {
  let made = false;
  return onSnapshot(profileRef(user.uid), { includeMetadataChanges: true }, (snap) => {
    if (snap.exists()) {
      onChange(fromProfileDoc(snap));
      return;
    }
    // 手もとの写しに無いだけかもしれないので、サーバが「無い」と言うまで待つ
    if (snap.metadata.fromCache || made) return;
    made = true;
    // ログインする前に書いていた字を、そのまま引き継ぐ
    saveProfile({ userId: user.uid, nickname: user.displayName ?? "", photoUrl: user.photoURL, hand: guestHand() }).catch(onError);
  }, onError);
}
