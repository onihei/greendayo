"use client";

import { auth } from "@/lib/firebase";

async function bearer(): Promise<Record<string, string>> {
  const t = await auth.currentUser?.getIdToken();
  return t ? { authorization: `Bearer ${t}` } : {};
}

export async function uploadFile(blob: Blob, kind: "bbs" | "profile"): Promise<string> {
  const fd = new FormData();
  fd.append("file", blob, "photo.jpg");
  fd.append("kind", kind);
  const res = await fetch("/api/upload", { method: "POST", body: fd, headers: await bearer() });
  if (!res.ok) throw new Refused(res.status);
  return ((await res.json()) as { url: string }).url;
}

class Refused extends Error {
  constructor(readonly status: number) {
    super(`upload failed: ${status}`);
  }
}

/** 送れなかったわけを、押した人の言葉で */
export function whyNot(e: unknown): string {
  const s = e instanceof Refused ? e.status : 0;
  if (s === 429) return "写真を続けて送りすぎました。しばらくしてから、もう一度押してください";
  if (s === 401 || s === 403) return "ログインが切れています。ログインし直してください";
  if (s) return "写真を送れませんでした。もう一度押してください";
  return "電波がないので、写真を送れませんでした。もう一度押してください";
}

export async function deleteUploaded(url: string): Promise<void> {
  const rel = url.replace(/^https?:\/\/[^/]+/, "").replace(/^\/?(storage\/)?/, "");
  await fetch(`/api/upload/${rel}`, { method: "DELETE", headers: await bearer() });
}
