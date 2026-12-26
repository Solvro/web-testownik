"use client";

import type { WrappedStoryData } from "@testownik/core/wrapped/types";
import { useRouter } from "next/navigation";
import { useContext, useEffect, useMemo, useState } from "react";

import { AppContext } from "@/app-context";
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

/** WebGL takes only pictures of our own origin, so the photo goes through the image route. */
const samePhoto = (photo: string) =>
  `/_next/image?url=${encodeURIComponent(photo)}&w=384&q=75`;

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
  const { user } = useContext(AppContext);
  const photo = user?.photo ?? "";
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

  const openNumbers = () => {
    setChoice("page");
  };
  const closeStory = () => {
    router.push("/quizzes");
  };

  return (
    <FilmStage onNumbers={openNumbers} onClose={closeStory}>
      {film === null
        ? null
        : (loading) => (
            <film.Film
              {...loading}
              semester={semester}
              shareText={text}
              hideNames={hideNames}
              photo={photo === "" ? null : samePhoto(photo)}
              onNumbers={openNumbers}
              onClose={closeStory}
              onFail={setFailure}
            />
          )}
    </FilmStage>
  );
}
