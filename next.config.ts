import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // 電波が切れているあいだにタブを押しても、ブラウザの「接続できません」に変えず、つながるのを待つ
  experimental: { useOffline: true },
  // public/ はそのままだと毎回たずねに来る。書き順・絵・声は、1 週間は手もとのものを使う。
  // * ではなく + にする。* だと /games のページそのものまで 1 週間古いままになる
  async headers() {
    return ["strokes", "tex", "voice", "games", "chalk", "icons"].map((dir) => ({
      source: `/${dir}/:path+`,
      headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" }],
    }));
  },
};

export default nextConfig;
