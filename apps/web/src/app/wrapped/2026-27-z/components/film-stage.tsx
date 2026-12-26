"use client";

import { X } from "lucide-react";
import type { StaticImageData } from "next/image";
import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import LogoFull from "@/assets/logo-full.svg";
import { cn } from "@/lib/utils";

import { SEASON } from "../story/captions";

const SNOW = "#e9e7e2";
const POSTER_PHONE = "/images/wrapped/opening-phone.webp";
const POSTER_DESKTOP = "/images/wrapped/opening-desktop.webp";

/** Relative byte weights of the film's assets for truthful loading progress. */
const ASSET_WEIGHTS: readonly (readonly [string, number])[] = [
  ["person.bin", 435],
  ["house-light.webp", 327],
  ["house.bin", 229],
  ["person.webp", 174],
  ["house.webp", 139],
  ["print-rest.webp", 41],
  ["faces.webp", 12],
  ["macro.webp", 6],
  ["golem.png", 6],
  ["print-low.webp", 4],
  ["yard.webp", 3],
];
const TOTAL_WEIGHT = ASSET_WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0);

/** Matches the film's opening button, link and close styles. */
const BUTTON_CLASS =
  "relative overflow-hidden rounded-full bg-[#f3efe6] px-8 py-3 text-lg font-semibold text-[#1d2942] shadow-[0_2px_16px_rgba(20,30,55,.3)] focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#1d2946] landscape:col-start-2 [@media(max-height:480px)]:py-1.5 [@media(max-height:480px)]:text-base";
const QUIET_CLASS =
  "rounded-sm py-2 text-lg font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1d2946] landscape:justify-self-start [@media(max-height:480px)]:py-1";
const ROUND_CLASS =
  "grid size-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-[#1d2946]";

/** Nothing behind a full-screen film should scroll or take the focus. */
function usePageBehind(): void {
  // Undone before the numbers appear: they cannot take the focus while inert.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const { body } = document;
    const previous = {
      overflow: root.style.overflow,
      root: root.style.backgroundColor,
      body: body.style.background,
    };
    root.style.overflow = "hidden";
    // Safari tints its toolbars with the colour of the page.
    root.style.backgroundColor = SNOW;
    body.style.background = SNOW;
    const behind = [...body.children].filter(
      (element) =>
        element instanceof HTMLElement &&
        !element.inert &&
        element.dataset.wrappedFilm === undefined,
    ) as HTMLElement[];
    for (const element of behind) {
      element.inert = true;
    }
    return () => {
      root.style.overflow = previous.overflow;
      root.style.backgroundColor = previous.root;
      body.style.background = previous.body;
      for (const element of behind) {
        element.inert = false;
      }
    };
  }, []);
}

/** Measures real asset download progress (0..1) and creeps gently on slow links. */
function useLoadingProgress(moduleLoaded: boolean, ready: boolean): number {
  const [progress, setProgress] = useState(0.06);

  useEffect(() => {
    if (ready) {
      return;
    }
    const seen = new Set<string>();
    let assetShare = 0;
    let lastAdvance = Date.now();
    const started = Date.now();

    const record = (entries: readonly PerformanceEntry[]) => {
      let changed = false;
      for (const entry of entries) {
        for (const [file] of ASSET_WEIGHTS) {
          if (entry.name.includes(`/slady/${file}`) && !seen.has(file)) {
            seen.add(file);
            changed = true;
          }
        }
      }
      if (changed) {
        let weight = 0;
        for (const [file, size] of ASSET_WEIGHTS) {
          if (seen.has(file)) {
            weight += size;
          }
        }
        assetShare = weight / TOTAL_WEIGHT;
        lastAdvance = Date.now();
      }
    };

    if (typeof performance !== "undefined" && typeof performance.getEntriesByType === "function") {
      record(performance.getEntriesByType("resource"));
    }

    let observer: PerformanceObserver | null = null;
    if (typeof PerformanceObserver !== "undefined") {
      try {
        observer = new PerformanceObserver((list) => {
          record(list.getEntries());
        });
        observer.observe({ type: "resource", buffered: true });
      } catch {
        observer = null;
      }
    }

    const update = () => {
      const now = Date.now();
      const target = moduleLoaded
        ? 0.22 + 0.7 * assetShare + (0.94 - (0.22 + 0.7 * assetShare)) * 0.45 * (1 - Math.exp(-(now - lastAdvance) / 9000))
        : 0.06 + 0.14 * (1 - Math.exp(-(now - started) / 4500));
      setProgress((current) => Math.max(current, Math.min(0.95, target)));
    };
    update();
    const timer = window.setInterval(update, 180);
    return () => {
      window.clearInterval(timer);
      observer?.disconnect();
    };
  }, [moduleLoaded, ready]);

  return ready ? 1 : progress;
}

interface FilmStageProps {
  children?: React.ReactNode;
  loaded?: boolean;
  onNumbers?: () => void;
  onClose?: () => void;
}

/**
 * The whole screen for the film. Shows a still of the opening immediately with
 * logo, title and the button (with loading progress); pressing it early starts
 * as soon as the film is ready, and the live picture fades in over the still.
 */
export function FilmStage({
  children,
  loaded = children !== undefined && children !== null,
  onNumbers,
  onClose,
}: FilmStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [filmState, setFilmState] = useState<{ ready: boolean; hasCanvas: boolean }>({
    ready: false,
    hasCanvas: false,
  });
  const [wantedStart, setWantedStart] = useState(false);
  const [posterFading, setPosterFading] = useState(false);
  const [posterDone, setPosterDone] = useState(false);
  const startedEarlyRef = useRef(false);

  const liveReady = filmState.ready;
  const { hasCanvas } = filmState;
  const posterGone = posterDone || (liveReady && !hasCanvas);
  const progress = useLoadingProgress(loaded, liveReady);

  usePageBehind();

  useEffect(() => {
    stageRef.current?.focus({ preventScroll: true });
  }, []);

  // Keep the loading film non-interactive behind the poster until it is ready.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (host !== null) {
      host.inert = !liveReady;
    }
  }, [liveReady]);

  // Watch the mounted film until its first picture is painted and its button enabled.
  useEffect(() => {
    const host = hostRef.current;
    if (!loaded || host === null || liveReady) {
      return;
    }
    const inspect = () => {
      if (host.childElementCount === 0) {
        return false;
      }
      const startButton = host.querySelector<HTMLButtonElement>('[data-words="opening"] button');
      const canvas = host.querySelector<HTMLCanvasElement>("canvas");
      const withCanvas = canvas !== null;
      if (startButton === null && !withCanvas) {
        setFilmState({ ready: true, hasCanvas: false });
        return true;
      }
      const buttonEnabled = startButton?.disabled !== true;
      const canvasPainted = !withCanvas || canvas.style.opacity === "1";
      if (buttonEnabled && canvasPainted) {
        setFilmState({ ready: true, hasCanvas: withCanvas });
        return true;
      }
      return false;
    };

    const observer = new MutationObserver(() => {
      if (inspect()) {
        observer.disconnect();
      }
    });
    observer.observe(host, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["disabled", "style", "class"],
    });
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled && inspect()) {
        observer.disconnect();
      }
    });
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [loaded, liveReady]);

  // When the live film becomes ready: start immediately if pressed early, and cross-fade out the poster.
  useEffect(() => {
    if (!liveReady || !hasCanvas) {
      return;
    }
    if (wantedStart && !startedEarlyRef.current) {
      startedEarlyRef.current = true;
      const startButton = hostRef.current?.querySelector<HTMLButtonElement>('[data-words="opening"] button');
      startButton?.click();
    }
    const fadeDelay = wantedStart ? 140 : 480;
    const fadeTimer = window.setTimeout(() => {
      setPosterFading(true);
    }, fadeDelay);
    const doneTimer = window.setTimeout(() => {
      setPosterDone(true);
    }, fadeDelay + 440);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [liveReady, hasCanvas, wantedStart]);

  // Allow Escape to close while the poster is still covering the stage.
  useEffect(() => {
    if (posterGone || onClose === undefined) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !liveReady) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [posterGone, liveReady, onClose]);

  const percent = Math.round(progress * 100);
  const showOverlay = !posterGone;
  const overlayInteractive = !liveReady || (hasCanvas && !posterFading && !wantedStart);

  const handleStartClick = () => {
    if (liveReady && !startedEarlyRef.current) {
      startedEarlyRef.current = true;
      const startButton = hostRef.current?.querySelector<HTMLButtonElement>('[data-words="opening"] button');
      startButton?.click();
      setWantedStart(true);
      setPosterFading(true);
      return;
    }
    setWantedStart(true);
  };

  return createPortal(
    <div
      ref={stageRef}
      data-wrapped-film=""
      role="dialog"
      aria-modal="true"
      aria-label="Testownik Wrapped"
      tabIndex={-1}
      className="fixed inset-0 z-50 overflow-hidden bg-[#e9e7e2] text-[#1d2946] outline-none"
    >
      <div
        ref={hostRef}
        className="absolute inset-0"
        aria-hidden={!liveReady}
      >
        {children}
      </div>

      {showOverlay ? (
        <div
          data-opening-poster=""
          aria-hidden={!overlayInteractive}
          className={cn(
            "absolute inset-0 z-10 overflow-hidden bg-[#e9e7e2] transition-opacity duration-400 select-none",
            posterFading ? "pointer-events-none opacity-0" : "opacity-100",
          )}
        >
          <picture className="pointer-events-none absolute inset-0 block size-full">
            <source media="(orientation: landscape)" srcSet={POSTER_DESKTOP} />
            <img
              src={POSTER_PHONE}
              alt=""
              decoding="sync"
              fetchPriority="high"
              className="size-full object-cover object-center"
            />
          </picture>

          <div
            className={cn(
              "absolute inset-x-[6%] top-[64%] bottom-[max(1rem,env(safe-area-inset-bottom))] grid content-start justify-items-center text-center transition-opacity duration-300 landscape:top-[70%] [@media(max-height:480px)]:top-[66%]",
              wantedStart && liveReady && "opacity-0",
            )}
          >
            <div className="grid content-start justify-items-center gap-4 [grid-area:1/1] [@media(max-height:480px)]:gap-1.5">
              <Image
                src={LogoFull as StaticImageData}
                alt="Testownik"
                className="h-9 w-auto landscape:h-11 [@media(max-height:480px)]:h-7"
              />
              <h1 className="text-2xl leading-snug font-semibold landscape:text-3xl [@media(max-height:480px)]:text-xl">
                {SEASON}
              </h1>
              <div className="mt-1 grid items-center justify-items-center gap-x-9 gap-y-2 landscape:grid-cols-[1fr_auto_1fr] portrait:[@media(max-height:600px)]:-mt-1 portrait:[@media(max-height:600px)]:gap-y-0.5">
                <button
                  type="button"
                  aria-pressed={wantedStart}
                  aria-busy={!liveReady}
                  className={BUTTON_CLASS}
                  onClick={handleStartClick}
                >
                  <span
                    aria-hidden="true"
                    data-loading-fill=""
                    className={cn(
                      "pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-300 ease-out",
                      wantedStart ? "bg-[#1d2942]/18" : "bg-[#1d2942]/11",
                    )}
                    style={{ width: `${percent.toString()}%` }}
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-x-0 bottom-0 h-[3px] origin-left transition-transform duration-300 ease-out",
                      wantedStart ? "bg-[#1d2942]/65" : "bg-[#1d2942]/40",
                    )}
                    style={{ transform: `scaleX(${progress.toFixed(3)})` }}
                  />
                  <span className="relative">Zobacz</span>
                </button>
                {onNumbers === undefined ? null : (
                  <button
                    type="button"
                    className={QUIET_CLASS}
                    onClick={onNumbers}
                  >
                    Wszystkie liczby
                  </button>
                )}
              </div>
              <span role="status" className="sr-only">
                {wantedStart
                  ? `Uruchamianie filmu, wczytano ${percent.toString()}%`
                  : `Wczytywanie filmu, ${percent.toString()}%`}
              </span>
            </div>
          </div>

          {onClose === undefined ? null : (
            <div className="absolute inset-x-0 top-[max(.6rem,env(safe-area-inset-top))] flex justify-end px-3">
              <button
                type="button"
                className={ROUND_CLASS}
                aria-label="Zamknij"
                onClick={onClose}
              >
                <X className="size-5" />
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
