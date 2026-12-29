"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Notice } from "@/components/shell/notice";

export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <Notice title="うまく開けませんでした" text="もう一度ひらくと、なおることがあります。">
      <Link href="/" className="btn btn-line btn-big">黒板へ</Link>
      <button type="button" className="btn btn-dark btn-big" onClick={() => retry()}>もう一度ひらく</button>
    </Notice>
  );
}
