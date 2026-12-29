import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import { safeJoin } from "@/lib/uploads";
import { memberOf } from "@/lib/server/member";

export const runtime = "nodejs";

/** 黒板の写真は会員なら誰でも、プロフィールの写真は本人だけが捨てられる */
export async function DELETE(req: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const uid = await memberOf(req);
  if (!uid) return NextResponse.json({ error: "login required" }, { status: 401 });
  const { path: parts } = await ctx.params;
  const rel = parts.join("/");
  const mine = `profile/${uid.replace(/[^\w-]/g, "")}/`;
  if (!/^bbs\/photo\/[\w.-]+$/.test(rel) && !(rel.startsWith(mine) && /^[\w.-]+$/.test(rel.slice(mine.length)))) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const full = safeJoin(rel);
  if (!full) return NextResponse.json({ error: "invalid path" }, { status: 400 });
  try {
    await fs.unlink(full);
    await fs.unlink(`${full}.meta.json`).catch(() => undefined);
    return NextResponse.json({ deleted: rel });
  } catch (e) {
    const gone = (e as NodeJS.ErrnoException).code === "ENOENT";
    return NextResponse.json({ error: gone ? "not found" : "delete failed" }, { status: gone ? 404 : 500 });
  }
}
