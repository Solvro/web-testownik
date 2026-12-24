"use client";

import type { WrappedStoryData } from "@testownik/core/wrapped/types";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { usePrefersReducedMotion } from "../../2025-26-l/use-prefers-reduced-motion";
import type { Flight as FlightComponent } from "../flight/flight";
import { digits } from "../fonts";
import { createSemester } from "../story/semester";
import "../winter.css";
import { PaperPage } from "./paper-page";

/** The film, or the same facts as a page. */
export function Story({ data }: { data: WrappedStoryData }) {
  const router = useRouter();
  const semester = useMemo(() => createSemester(data), [data]);
  const prefersReducedMotion = usePrefersReducedMotion();
  const [choice, setChoice] = useState<"film" | "page" | null>(null);
  const [failed, setFailed] = useState(false);
  const [film, setFilm] = useState<{ Flight: typeof FlightComponent } | null>(
    null,
  );
  const [stop, setStop] = useState(0);
  const [hideNames, setHideNames] = useState(false);

  const showFilm =
    !failed && (choice === null ? !prefersReducedMotion : choice === "film");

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
          setFailed(true);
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
          notice={
            failed
              ? "Ta przeglądarka nie może pokazać przelotu. Wszystkie liczby są tutaj."
              : undefined
          }
          hideNames={hideNames}
          onHideNames={setHideNames}
          onWatch={
            failed
              ? null
              : () => {
                  setStop(0);
                  setChoice("film");
                }
          }
        />
      </div>
    );
  }

  return film === null ? (
    <div className="fixed inset-0 z-50 bg-[#04060e]" />
  ) : (
    <film.Flight
      semester={semester}
      initialStop={stop}
      hideNames={hideNames}
      onHideNames={setHideNames}
      onStop={setStop}
      onPage={() => {
        setChoice("page");
      }}
      onClose={() => {
        router.push("/quizzes");
      }}
      onFail={() => {
        setFailed(true);
      }}
    />
  );
}
