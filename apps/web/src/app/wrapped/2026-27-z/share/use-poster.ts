"use client";

import { useEffect, useState } from "react";

import type { Semester } from "../story/semester";
import { createPoster } from "./poster";
import type { Poster, PosterOptions } from "./poster";

export interface PosterState {
  poster: Poster | null;
  failed: boolean;
  options: PosterOptions;
  setOptions: (options: PosterOptions) => void;
}

/**
 * The finished image, ready before anyone taps: iOS forgets the tap while an
 * image is being drawn and then refuses to open the share sheet.
 */
export function usePoster(semester: Semester, enabled: boolean): PosterState {
  const [options, setOptions] = useState<PosterOptions>({
    rank: false,
    activity: false,
  });
  const [result, setResult] = useState<{
    options: PosterOptions;
    poster: Poster | null;
  } | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let url: string | null = null;
    let cancelled = false;
    createPoster(semester, options)
      .then((poster) => {
        if (cancelled) {
          URL.revokeObjectURL(poster.url);
        } else {
          url = poster.url;
          setResult({ options, poster });
        }
      })
      .catch((error: unknown) => {
        console.error("Wrapped poster:", error);
        if (!cancelled) {
          setResult({ options, poster: null });
        }
      });
    return () => {
      cancelled = true;
      if (url !== null) {
        URL.revokeObjectURL(url);
      }
    };
  }, [semester, options, enabled]);

  // An image drawn with other options is not the one that would be shared.
  const current = result?.options === options ? result : null;
  return {
    poster: current?.poster ?? null,
    failed: current !== null && current.poster === null,
    options,
    setOptions,
  };
}
