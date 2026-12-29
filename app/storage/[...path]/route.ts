import { readFile } from "node:fs/promises";
import { safeJoin } from "@/lib/uploads";

// 本番の /storage は nginx が直接返すので、ここには来ない。手もとで動かすときだけの代わり。
export async function GET(_req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  const { path } = await ctx.params;
  const full = safeJoin(path.join("/"));
  if (!full) return new Response(null, { status: 404 });
  try {
    const buf = await readFile(full);
    return new Response(new Uint8Array(buf), { headers: { "content-type": "image/jpeg", "cache-control": "no-store" } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
