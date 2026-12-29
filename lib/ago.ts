/** 「さっき」「3時間前」「きのう」「4月4日」 */
export function ago(d: Date, now = new Date()): string {
  const s = (now.getTime() - d.getTime()) / 1000;
  if (s < 60) return "さっき";
  if (s < 3600) return `${Math.floor(s / 60)}分前`;
  const day = (x: Date) => Math.floor((x.getTime() - x.getTimezoneOffset() * 60000) / 86400000);
  const n = day(now) - day(d);
  if (n <= 0) return `${Math.floor(s / 3600)}時間前`;
  if (n === 1) return "きのう";
  if (n < 7) return `${n}日前`;
  const md = `${d.getMonth() + 1}月${d.getDate()}日`;
  return d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}年${md}`;
}
