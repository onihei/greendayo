import type { Metadata, Viewport } from "next";
import { Klee_One, Zen_Maru_Gothic } from "next/font/google";
import { AuthProvider } from "@/components/auth/auth-provider";
import { Shell } from "@/components/shell/shell";
import { firstLight } from "@/lib/daylight";
import "./globals.css";

// 日本語は字の範囲ごとに分かれて届くので、先読みはしない
const klee = Klee_One({ variable: "--font-klee-one", weight: "600", preload: false, display: "swap" });

// プロフ帳などに「刷ってある」字
const maru = Zen_Maru_Gothic({ variable: "--font-maru", weight: ["700", "900"], preload: false, display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://susipero.com"),
  title: { default: "すしぺろ — どこでも書けて、だれでも消せる黒板", template: "%s | すしぺろ" },
  description: "みんなで使う 1 枚の黒板。好きな所にチョークで書いて、写真を貼って、足りなくなったら広げられます。",
  applicationName: "すしぺろ",
  appleWebApp: { capable: true, title: "すしぺろ", statusBarStyle: "default" },
  openGraph: { siteName: "すしぺろ", type: "website", locale: "ja_JP" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja" className={`${klee.variable} ${maru.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: firstLight(process.env.NODE_ENV !== "production") }} />
      </head>
      <body>
        <AuthProvider>
          <Shell>{children}</Shell>
        </AuthProvider>
      </body>
    </html>
  );
}
