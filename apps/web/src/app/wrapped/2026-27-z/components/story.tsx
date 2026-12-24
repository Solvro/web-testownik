"use client";

import type { WrappedStoryData } from "@testownik/core/wrapped/types";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { usePrefersReducedMotion } from "../../2025-26-l/use-prefers-reduced-motion";
import type { Flight as FlightComponent } from "../flight/flight";
import { digits } from "../fonts";
import { createSemester } from "../story/semester";
import "../winter.css";
import { Opening, OpeningLight } from "./opening";
import { PaperPage } from "./paper-page";
import { TEXT_AREA } from "./text-area";

const FAILURES = {
  missing:
    "Ta przeglądarka nie może pokazać przelotu. Wszystkie liczby są tutaj.",
  offline: "Nie udało się wczytać przelotu. Wszystkie liczby są tutaj.",
  lost: "Przelot został przerwany.",
};

/** The film, or the same facts as a page. */
export function Story({ data }: { data: WrappedStoryData }) {
  const router = useRouter();
  const semester = useMemo(() => createSemester(data), [data]);
  const prefersReducedMotion = usePrefersReducedMotion();
  const [choice, setChoice] = useState<"film" | "page" | null>(null);
  const [failure, setFailure] = useState<keyof typeof FAILURES | null>(null);
  const [film, setFilm] = useState<{ Flight: typeof FlightComponent } | null>(
    null,
  );
  const [stop, setStop] = useState(0);
  const [hideNames, setHideNames] = useState(false);

  const showFilm =
    failure === null &&
    (choice === null ? !prefersReducedMotion : choice === "film");

  useEffect(() => {
    if (!showFilm) {
      return;
    }
    let cancelled = false;
    import("../flight/flight").then(
      (module) => {
        if (!cancelled) {
          setFilm({ Flight: module.Flight });
        }
      },
      () => {
        if (!cancelled) {
          setFailure("offline");
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [showFilm]);

  if (!showFilm) {
    return (
      <div className={digits.variable}>
        <PaperPage
          semester={semester}
          focusStop={
            stop === 0 || stop === semester.stops.length - 1
              ? null
              : semester.stops[stop]
          }
          notice={failure === null ? undefined : FAILURES[failure]}
          hideNames={hideNames}
          onHideNames={setHideNames}
          watchLabel={failure === null ? "Obejrzyj przelot" : "Wznów przelot"}
          onWatch={
            failure === "missing"
              ? null
              : () => {
                  if (failure === null) {
                    setStop(0);
                  }
                  setFailure(null);
                  setChoice("film");
                }
          }
        />
      </div>
    );
  }

  const showPage = () => {
    setChoice("page");
  };
  return film === null ? (
    <div className="winter fixed inset-0 z-50 overflow-hidden bg-(--night) text-(--starlight)">
      <OpeningLight />
      <div className={TEXT_AREA}>
        <div className="max-h-full overflow-y-auto">
          <Opening semester={semester} onPage={showPage} />
        </div>
      </div>
    </div>
  ) : (
    <film.Flight
      semester={semester}
      initialStop={stop}
      hideNames={hideNames}
      onHideNames={setHideNames}
      onStop={setStop}
      onPage={showPage}
      onClose={() => {
        router.push("/quizzes");
      }}
      onFail={setFailure}
    />
  );
}
