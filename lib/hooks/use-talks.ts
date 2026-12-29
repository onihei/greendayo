"use client";

import { useEffect, useState } from "react";
import { observeTalks } from "@/lib/firestore/talks";
import type { Talk } from "@/types/talk";

export function useTalks(sessionId: string | null, count: number): { talks: Talk[]; ready: boolean } {
  const [talks, setTalks] = useState<Talk[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setTalks([]);
    setReady(!sessionId);
  }, [sessionId]);
  useEffect(() => {
    if (!sessionId) return;
    return observeTalks(sessionId, count, (next) => {
      setTalks(next);
      setReady(true);
    }, () => setReady(true));
  }, [sessionId, count]);
  return { talks, ready };
}
