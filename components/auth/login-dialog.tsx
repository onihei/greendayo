"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  GithubAuthProvider,
  TwitterAuthProvider,
  getAdditionalUserInfo,
  signInWithPopup,
  signOut,
  type AuthProvider,
} from "firebase/auth";
import { FirebaseError } from "firebase/app";
import { Phrase } from "@/components/shell/phrase";
import { auth } from "@/lib/firebase";
import { useUiStore } from "@/stores/ui";

type ProviderId = "github" | "x";

const PROVIDERS: { id: ProviderId; label: string; create: () => AuthProvider }[] = [
  { id: "github", label: "GitHub でログイン", create: () => new GithubAuthProvider() },
  { id: "x", label: "X でログイン", create: () => new TwitterAuthProvider() },
];

// 前回使ったログイン方法 (この端末のみ)。複数アカウント作成の防止用。
const LAST_PROVIDER_KEY = "susipero:lastLoginProvider";

function readLastProvider(): ProviderId | null {
  try {
    const v = localStorage.getItem(LAST_PROVIDER_KEY);
    return v === "github" || v === "x" ? v : null;
  } catch {
    return null;
  }
}

function writeLastProvider(id: ProviderId) {
  try {
    localStorage.setItem(LAST_PROVIDER_KEY, id);
  } catch {
    // 保存できなくてもログイン自体は続行
  }
}

function errorMessage(e: unknown): string | null {
  if (e instanceof FirebaseError) {
    switch (e.code) {
      case "auth/popup-closed-by-user":
      case "auth/cancelled-popup-request":
        return null;
      case "auth/account-exists-with-different-credential":
        return "このメールアドレスでは、もう片方の方法でログインしたことがあります。そちらを押してください。";
      case "auth/popup-blocked":
        return "ログインの窓を、ブラウザが止めました。もう一度押すと開くことがあります。だめなら、アドレス欄の印から許可してください。";
      case "auth/network-request-failed":
        return "電波がないので、ログインできませんでした。つながってから、もう一度押してください。";
    }
  }
  return "ログインできませんでした。もう一度押してください。";
}

export function LoginDialog() {
  const login = useUiStore((s) => s.login);
  const close = useUiStore((s) => s.closeLogin);
  const box = useRef<HTMLDialogElement>(null);
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<ProviderId | null>(null);

  useEffect(() => {
    const d = box.current;
    if (!d) return;
    if (login && !d.open) {
      setError(null);
      setLast(readLastProvider());
      d.showModal();
    } else if (!login && d.open) d.close();
  }, [login]);

  // 開いたまま、ブラウザの「戻る」で別のページへ移ったら閉じる
  useEffect(close, [path, close]);

  const onLogin = async (id: ProviderId, create: () => AuthProvider) => {
    setBusy(true);
    setError(null);
    try {
      const result = await signInWithPopup(auth, create());
      if (id === "x") {
        const email = result.user.email ?? result.user.providerData.find((p) => p.providerId === "twitter.com")?.email;
        if (!email) {
          // メールアドレスのない X アカウントは受け付けない。
          // 今回新規に作られたアカウントだけ消し、既存アカウントは消さずにログアウトのみ。
          if (getAdditionalUserInfo(result)?.isNewUser) await result.user.delete().catch(() => signOut(auth));
          else await signOut(auth);
          setError("メールアドレスを登録していない X ではログインできません。X に登録するか、GitHub でログインしてください。");
          return;
        }
      }
      writeLastProvider(id);
      close();
    } catch (e) {
      console.error(e);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // 前回の方法を先頭に並べる
  const ordered = [...PROVIDERS].sort((a, b) => Number(b.id === last) - Number(a.id === last));

  return (
    <dialog ref={box} className="sheet-dialog" aria-labelledby="login-title" onClose={close} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="p-6">
        <h2 id="login-title" className="font-klee text-[21px] font-semibold">ログイン</h2>
        <p className="mt-1.5 text-[14px] leading-relaxed text-ink/80"><Phrase text={login?.why || "名札をつけると、黒板に残したり、手紙を書いたりできます。"} /></p>
        <div className="mt-5 grid gap-2.5">
          {ordered.map((p) => (
            <button key={p.id} type="button" disabled={busy} onClick={() => onLogin(p.id, p.create)} className={`btn btn-big relative ${p.id === last || !last ? "btn-dark" : "btn-line"}`}>
              {p.id === "github" ? <GithubMark /> : <XMark />}
              {p.label}
              {p.id === last && <span className="absolute -top-2 right-3 rounded-full bg-red-ink px-2 text-[11px] leading-[18px] text-white">前回</span>}
            </button>
          ))}
        </div>
        {last && <p className="mt-3 text-[12px] leading-relaxed text-ink/70"><Phrase text={`前回は ${last === "x" ? "X" : "GitHub"} でログインしました。もう片方でログインすると、別の人としてはいります。`} /></p>}
        {busy && <p className="mt-3 text-[14px] text-ink/70">開いた窓で続けてください</p>}
        {error && <p role="alert" className="mt-3 text-[14px] leading-relaxed text-red-ink"><Phrase text={error} /></p>}
        <p className="mt-4 text-[12px] leading-relaxed text-ink/70">
          ログインすると<a href="/terms.html" target="_blank" className="underline">利用規約</a>と<a href="/privacy-policy.html" target="_blank" className="underline">プライバシーポリシー</a><Phrase text="に|同意したものと|みなします。" />
        </p>
        <button type="button" onClick={close} className="btn btn-quiet mt-4 w-full">あとで</button>
      </div>
    </dialog>
  );
}

const GithubMark = () => (
  <svg viewBox="0 0 16 16" width="18" height="18" fill="currentColor" aria-hidden><path d="M8 0C3.580 0 0 3.580 0 8c0 3.540 2.290 6.530 5.470 7.590.4.070.550-.170.550-.380 0-.190-.010-.820-.010-1.490-2.010.370-2.530-.490-2.690-.940-.090-.230-.480-.940-.820-1.130-.280-.150-.680-.520-.010-.530.630-.010 1.080.580 1.230.820.720 1.210 1.870.870 2.330.660.070-.520.280-.870.510-1.070-1.780-.200-3.640-.890-3.640-3.950 0-.870.310-1.590.820-2.150-.080-.200-.360-1.020.080-2.120 0 0 .670-.210 2.200.820.640-.180 1.320-.270 2-.270s1.360.090 2 .270c1.530-1.040 2.200-.820 2.200-.820.440 1.100.160 1.920.080 2.120.510.560.820 1.270.820 2.150 0 3.070-1.870 3.750-3.650 3.950.290.250.540.730.540 1.480 0 1.070-.010 1.930-.010 2.200 0 .210.150.460.550.380A8.010 8.010 0 0 0 16 8c0-4.420-3.580-8-8-8z" /></svg>
);
const XMark = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden><path d="M18.244 2.250h3.308l-7.227 8.260 8.502 11.240H16.170l-5.214-6.817L4.990 21.750H1.680l7.730-8.835L1.254 2.250H8.080l4.713 6.231zm-1.161 17.520h1.833L7.084 4.126H5.117z" /></svg>
);
