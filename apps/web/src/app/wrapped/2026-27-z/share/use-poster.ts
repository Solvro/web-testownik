"use client";

import { useEffect, useRef, useState } from "react";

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

/** Everything drawn for one report, by its options. Null is a failure. */
type Drawn = ReadonlyMap<string, Poster | null>;

const NOTHING: Drawn = new Map();

const keyOf = (kind: PosterKind, rank: boolean) =>
  `${kind} ${rank ? "with" : "without"} rank`;

/**
 * The finished images, ready before anyone taps: iOS forgets the tap while an
 * image is being drawn and then refuses to open the share sheet.
 *
 * They are drawn one at a time and only while `enabled`. Each one is kept until
 * the report changes or the page is left, so an address on show always works.
 */
export function usePoster(semester: Semester, enabled: boolean): PosterState {
  const [kind, setKind] = useState<PosterKind>("numbers");
  const [rank, setRank] = useState(false);
  const [drawn, setDrawn] = useState(NOTHING);
  const work = useRef<{ busy: boolean; urls: string[] } | null>(null);
  const kinds: PosterKind[] =
    semester.grid === null ? ["numbers"] : ["numbers", "hours"];
  const next = kinds.find((value) => !drawn.has(keyOf(value, rank)));

  useEffect(() => {
    const urls: string[] = [];
    work.current = { busy: false, urls };
    return () => {
      work.current = null;
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      setDrawn(NOTHING);
    };
  }, [semester]);

  useEffect(() => {
    const { current } = work;
    if (!enabled || next === undefined || current === null || current.busy) {
      return;
    }
    current.busy = true;
    const finish = (poster: Poster | null) => {
      if (work.current !== current) {
        // Nobody will ever see it.
        if (poster !== null) {
          URL.revokeObjectURL(poster.url);
        }
        return;
      }
      current.busy = false;
      if (poster !== null) {
        current.urls.push(poster.url);
      }
      setDrawn((before) => new Map(before).set(keyOf(next, rank), poster));
    };
    createPoster(semester, { kind: next, rank }).then(
      finish,
      (error: unknown) => {
        console.error("Wrapped poster:", error);
        finish(null);
      },
    );
    // `drawn` starts the next one, also after the options changed meanwhile.
  }, [semester, rank, enabled, next, drawn]);

  const posters: Posters = {};
  for (const value of kinds) {
    const poster = drawn.get(keyOf(value, rank));
    if (poster != null) {
      posters[value] = poster;
    }
  }
  return {
    posters,
    failed: kinds.some((value) => drawn.get(keyOf(value, rank)) === null),
    kinds,
    kind,
    setKind,
    rank,
    setRank,
  };
}
