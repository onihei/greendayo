"use client";

import { useOffline } from "next/offline";
import { useLate } from "@/lib/pending";

/** ページの中身を待っているあいだの、ひとこと。すぐに開けば何も出ない */
export function Late() {
  const late = useLate(true);
  if (!late) return null;
  return (
    <div className="contextbar contextbar-page">
      <div role="status" className="slip bar bar-note">{late === "slow" ? "開いています" : "電波を待っています"}</div>
    </div>
  );
}

/** 電波が無いあいだ、どのページでも上に出しておく。つながると、押したところの続きが動く */
export function Offline() {
  const off = useOffline();
  return off ? <p role="status" className="slip offline">電波がありません</p> : null;
}
