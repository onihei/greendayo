import type { MetadataRoute } from "next";

/** ホーム画面に置いたときの、名前とアイコン */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "すしぺろ",
    short_name: "すしぺろ",
    description: "どこでも書けて、だれでも消せる、みんなの黒板。",
    lang: "ja",
    start_url: "/",
    display: "standalone",
    background_color: "#efe7d3",
    theme_color: "#efe7d3",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
