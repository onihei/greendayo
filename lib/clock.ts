let fixed: Date | null = null;
let read = false;

/** いまの時刻。開発中だけ、`?h=15.5&m=1` で、見たい時刻と月に変えられる */
export function clock(): Date {
  if (process.env.NODE_ENV !== "production" && !read) {
    read = true;
    const q = new URLSearchParams(location.search);
    if (q.has("h")) {
      const h = Number(q.get("h"));
      fixed = new Date();
      if (q.has("m")) fixed.setMonth(Number(q.get("m")) - 1);
      fixed.setHours(Math.floor(h), (h % 1) * 60);
    }
  }
  return fixed ?? new Date();
}
