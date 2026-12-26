"use client";

import type { WrappedStoryData } from "@testownik/core/wrapped/types";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { env } from "@/env";

import { usePrefersReducedMotion } from "../../2025-26-l/use-prefers-reduced-motion";
import type { Film as FilmComponent } from "../film/film";
import type { FilmFailure } from "../film/props";
import { shareText } from "../story/captions";
import { createSemester } from "../story/semester";
import "../winter.css";
import { FilmStage } from "./film-stage";
import { NumbersPage } from "./numbers-page";

const FAILURES: Record<FilmFailure, string> = {
  missing: "Ta przeglądarka nie może pokazać filmu.",
  offline: "Nie udało się wczytać filmu.",
  lost: "Film został przerwany.",
};

/** What the film draws with. */
function hasWebGL(): boolean {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (gl === null) {
    return false;
  }
  const canDraw =
    (gl.getExtension("EXT_color_buffer_float") ??
      gl.getExtension("EXT_color_buffer_half_float")) !== null;
  // Browsers allow only a few contexts at a time.
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return canDraw;
}

async function loadFilm(): Promise<typeof FilmComponent | FilmFailure> {
  if (!hasWebGL()) {
    return "missing";
  }
  try {
    const { Film } = await import("../film/film");
    return Film;
  } catch {
    return "offline";
  }
}

/** The film, or the same facts as a page. */
export function Story({ data }: { data: WrappedStoryData }) {
  const router = useRouter();
  const semester = useMemo(() => createSemester(data), [data]);
  const text = shareText(semester, env.NEXT_PUBLIC_SITE_URL);
  const prefersReducedMotion = usePrefersReducedMotion();
  const [choice, setChoice] = useState<"film" | "page" | null>(null);
  const [failure, setFailure] = useState<FilmFailure | null>(null);
  const [film, setFilm] = useState<{ Film: typeof FilmComponent } | null>(null);
  const [hideNames, setHideNames] = useState(false);

  const showFilm =
    failure === null &&
    (choice === null ? !prefersReducedMotion : choice === "film");

  useEffect(() => {
    if (!showFilm) {
      return;
    }
    let cancelled = false;
    void loadFilm().then((result) => {
      if (cancelled) {
        return;
      }
      if (typeof result === "string") {
        setFailure(result);
      } else {
        setFilm({ Film: result });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [showFilm]);

  if (!showFilm) {
    return (
      <NumbersPage
        semester={semester}
        shareText={text}
        notice={failure === null ? undefined : FAILURES[failure]}
        focusOnOpen={choice === "page" || failure !== null}
        hideNames={hideNames}
        onHideNames={setHideNames}
        onWatch={
          failure === "missing"
            ? null
            : () => {
                setFailure(null);
                setChoice("film");
              }
        }
      />
    );
  }

  return (
    <FilmStage>
      {film === null ? null : (
        <film.Film
          semester={semester}
          shareText={text}
          hideNames={hideNames}
          onNumbers={() => {
            setChoice("page");
          }}
          onClose={() => {
            router.push("/quizzes");
          }}
          onFail={setFailure}
        />
      )}
    </FilmStage>
  );
}
