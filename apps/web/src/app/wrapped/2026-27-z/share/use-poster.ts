"use client";

import { useEffect, useState } from "react";

import type { Semester } from "../story/semester";
import { createPoster } from "./poster";
import type { Poster, PosterKind } from "./poster";

type Posters = Partial<Record<PosterKind, Poster>>;

export interface PosterState {
  /** Ready images. The ones still being drawn are missing. */
  posters: Posters;
  failed: boolean;
  /** Without weekly data there is no chart to choose. */
  kinds: PosterKind[];
  kind: PosterKind;
  setKind: (kind: PosterKind) => void;
  rank: boolean;
  setRank: (rank: boolean) => void;
}

const NONE: Posters = {};

/**
 * The finished images, ready before anyone taps: iOS forgets the tap while an
 * image is being drawn and then refuses to open the share sheet.
 */
export function usePoster(semester: Semester, enabled: boolean): PosterState {
  const [kind, setKind] = useState<PosterKind>("numbers");
  const [rank, setRank] = useState(false);
  const [result, setResult] = useState<{
    rank: boolean;
    posters: Posters;
    failed: boolean;
  } | null>(null);
  const hasChart = semester.grid !== null;

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let posters: Posters = {};
    let cancelled = false;
    const release = () => {
      for (const { url } of Object.values(posters)) {
        URL.revokeObjectURL(url);
      }
    };
    const draw = async () => {
      for (const next of hasChart
        ? (["numbers", "hours"] as const)
        : (["numbers"] as const)) {
        const poster = await createPoster(semester, { kind: next, rank });
        posters = { ...posters, [next]: poster };
        // The effect can end while an image is being drawn.
        if (cancelled) {
          release();
          return;
        }
        setResult({ rank, posters, failed: false });
      }
    };
    draw().catch((error: unknown) => {
      console.error("Wrapped poster:", error);
      if (!cancelled) {
        setResult({ rank, posters, failed: true });
      }
    });
    return () => {
      cancelled = true;
      release();
    };
  }, [semester, rank, enabled, hasChart]);

  // An image with another choice about the rank is not the one to share.
  const current = result?.rank === rank ? result : null;
  return {
    posters: current?.posters ?? NONE,
    failed: current?.failed ?? false,
    kinds: hasChart ? ["numbers", "hours"] : ["numbers"],
    kind,
    setKind,
    rank,
    setRank,
  };
}
