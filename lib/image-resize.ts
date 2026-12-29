"use client";

/** 写真を、長い辺が max に収まる大きさの canvas にする。向きの情報 (EXIF) も反映する */
export async function shrinkImage(file: Blob, max: number): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  // 透けた所は、写真の紙の白にする
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

export function toJpeg(c: HTMLCanvasElement, quality = 0.84): Promise<Blob> {
  return new Promise((ok, ng) => c.toBlob((b) => (b ? ok(b) : ng(new Error("jpeg"))), "image/jpeg", quality));
}
