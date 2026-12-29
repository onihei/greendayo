"use client";

import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { dropLetters } from "@/lib/letter-box";
import { dropDraft } from "@/lib/profile/draft";

/** ログアウトする。この端末に置いてある、その人の書きかけも片付ける */
export async function leave(): Promise<void> {
  const uid = auth.currentUser?.uid;
  await signOut(auth);
  if (uid) dropDraft(uid);
  dropLetters();
}
