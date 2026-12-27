"use client";

import { ACCOUNT_TYPE } from "@testownik/core/user/types";
import type { WrappedStoryData } from "@testownik/core/wrapped/types";
import { useRouter } from "next/navigation";
import { useContext, useEffect, useMemo, useState } from "react";

import { AppContext } from "@/app-context";
import { env } from "@/env";
import { useUserProfile } from "@/hooks/use-user-profile";
import type { JWTPayload } from "@/lib/auth/types";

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

/**
 * People choose all kinds of profile pictures, so the photo from USOS comes first. Accounts without
 * USOS have a drawing there instead.
 */
function usePhotos(user: JWTPayload | null): readonly string[] {
  const { data: profile, isPending } = useUserProfile();
  const isFromUsos =
    user?.account_type === ACCOUNT_TYPE.STUDENT ||
    user?.account_type === ACCOUNT_TYPE.LECTURER;
  const own = user?.photo ?? "";
  const original = isFromUsos ? (profile?.default_photo ?? "") : "";
  const isWaiting = isFromUsos && isPending;
  return useMemo(
    () =>
      isWaiting
        ? []
        : [...new Set([original, own])]
            .filter((photo) => photo !== "")
            .map((photo) => samePhoto(photo)),
    [isWaiting, original, own],
  );
}

/** The film, or the same facts as a page. */
export function Story({ data }: { data: WrappedStoryData }) {
  const router = useRouter();
  const { user } = useContext(AppContext);
  const semester = useMemo(() => createSemester(data), [data]);
  const text = shareText(semester, env.NEXT_PUBLIC_SITE_URL);
  const photos = usePhotos(user);
  const prefersReducedMotion = usePrefersReducedMotion();
  const [choice, setChoice] = useState<"film" | "page" | null>(null);
  const [failure, setFailure] = useState<FilmFailure | null>(null);
  const [film, setFilm] = useState<{ Film: typeof FilmComponent } | null>(null);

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
    // Whoever came from the numbers goes back to them.
    if (choice === "film") {
      openNumbers();
    } else {
      router.push("/quizzes");
    }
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
              photos={photos}
              onNumbers={openNumbers}
              onClose={closeStory}
              onFail={setFailure}
            />
          )}
    </FilmStage>
  );
}
