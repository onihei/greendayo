import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_SIDE, MIN_FREE_BYTES, UPLOADS_DIR, jpegSize, safeJoin } from "@/lib/uploads";
import { memberOf, tooMany } from "@/lib/server/member";

export const runtime = "nodejs";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** 会員だけが、JPEG だけを置ける。置き場所と名前はサーバが決める */
export async function POST(req: Request): Promise<Response> {
  const uid = await memberOf(req);
  if (!uid) return fail("login required", 401);
  // 大きすぎるものは、受け取る前に断る
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 4096) return fail("file too large", 413);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const kind = form?.get("kind");
  if (!(file instanceof File)) return fail("file required", 400);
  if (kind !== "bbs" && kind !== "profile") return fail("kind required", 400);
  if (file.size > MAX_UPLOAD_BYTES) return fail("file too large", 413);
  const buf = Buffer.from(await file.arrayBuffer());
  const size = jpegSize(buf);
  if (!size) return fail("jpeg only", 415);
  if (!size.width || !size.height || Math.max(size.width, size.height) > MAX_UPLOAD_SIDE) return fail("image too large", 413);
  // 会員 1 人につき 10 分で 40 枚・1 日 150 枚、みんな合わせて 1 日 2000 枚まで
  if (tooMany([`up:${uid}`, 40, 600], [`upday:${uid}`, 150, 86400], ["up:all", 2000, 86400])) return fail("too many uploads", 429);

  // 名前を毎回変えるので、差し替えても古い絵がキャッシュから出ない
  const name = `${Date.now().toString(36)}${randomBytes(9).toString("hex")}.jpg`;
  const rel = kind === "bbs" ? `bbs/photo/${name}` : `profile/${uid.replace(/[^\w-]/g, "")}/${name}`;
  const full = safeJoin(rel);
  if (!full) return fail("invalid path", 400);
  await fs.mkdir(path.dirname(full), { recursive: true });
  const disk = await fs.statfs(UPLOADS_DIR).catch(() => null);
  if (disk && disk.bavail * disk.bsize < MIN_FREE_BYTES) return fail("no space left", 507);
  await fs.writeFile(full, buf);
  return NextResponse.json({ url: `/storage/${rel}` });
}
