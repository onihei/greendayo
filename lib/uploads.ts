import path from "node:path";

const DEFAULT_DIR = "/var/lib/susipero/uploads";

export const UPLOADS_DIR = process.env.SUSIPERO_UPLOADS_DIR
  ? path.resolve(process.env.SUSIPERO_UPLOADS_DIR)
  : DEFAULT_DIR;

/** 端末で 1280px の JPEG に縮めてから送るので、ふつうは 500KB に届かない */
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
export const MAX_UPLOAD_SIDE = 4096;
/** 置き場所の空きがこれを切ったら、新しい写真を断る */
export const MIN_FREE_BYTES = 1024 * 1024 * 1024;

/** JPEG の幅と高さ。JPEG でなければ null */
export function jpegSize(b: Buffer): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i++;
      continue;
    }
    // SOF0〜SOF15 (DHT・JPG・DAC を除く) に、大きさが書いてある
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    if (m === 0xd9 || m === 0xda) return null;
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

export function safeJoin(rel: string): string | null {
  const normalized = path
    .normalize(rel)
    .replace(/^([./\\])+/, "")
    .replace(/^\/+/, "");
  if (!normalized || normalized.startsWith("..") || normalized.includes("\0")) {
    return null;
  }
  const full = path.join(UPLOADS_DIR, normalized);
  const root = UPLOADS_DIR.endsWith(path.sep) ? UPLOADS_DIR : UPLOADS_DIR + path.sep;
  if (!full.startsWith(root) && full !== UPLOADS_DIR) {
    return null;
  }
  return full;
}
