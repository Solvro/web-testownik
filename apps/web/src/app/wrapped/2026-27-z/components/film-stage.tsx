"use client";

import { X } from "lucide-react";
import type { StaticImageData } from "next/image";
import Image from "next/image";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import LogoFull from "@/assets/logo-full.svg";
import { cn } from "@/lib/utils";

import { SEASON } from "../story/captions";

const SNOW = "#e9e7e2";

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

interface OpeningProps {
  progress: number;
  /** The button was pressed before the film was ready. */
  wanted: boolean;
  onStart: () => void;
  onNumbers: () => void;
  onClose: () => void;
}

/** A still of the opening, with everything where the film shows it too, so that nothing jumps. */
function Opening({
  progress,
  wanted,
  onStart,
  onNumbers,
  onClose,
}: OpeningProps) {
  const ready = progress >= 1;
  return (
    <div
      inert={ready}
      aria-hidden={ready}
      data-opening=""
      className={cn(
        "absolute inset-0 transition-[opacity,visibility] duration-500 select-none",
        ready && "invisible opacity-0",
      )}
    >
      <picture>
        <source
          media="(orientation: landscape)"
          srcSet="/images/wrapped/opening-desktop.webp"
        />
        <img
          src="/images/wrapped/opening-phone.webp"
          alt=""
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover"
        />
      </picture>
      <div className="absolute inset-x-[6%] top-[64%] grid justify-items-center gap-4 text-center landscape:top-[70%] [@media(max-height:480px)]:top-[66%] [@media(max-height:480px)]:gap-1.5">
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
            aria-pressed={wanted}
            className={BUTTON_CLASS}
            onClick={onStart}
          >
            <span
              role="progressbar"
              aria-label="Wczytywanie filmu"
              aria-valuenow={Math.round(progress * 100)}
              className={cn(
                "absolute inset-0 origin-left transition-transform duration-1000 ease-out",
                wanted ? "bg-[#1d2942]/25" : "bg-[#1d2942]/12",
              )}
              style={{ transform: `scaleX(${progress.toFixed(3)})` }}
            />
            <span className="relative">Zobacz</span>
          </button>
          <button type="button" className={QUIET_CLASS} onClick={onNumbers}>
            Wszystkie liczby
          </button>
        </div>
      </div>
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
    </div>
  );
}

interface FilmStageProps {
  /** Null as long as the film itself has not arrived. */
  children:
    | ((loading: {
        autoStart: boolean;
        onProgress: (progress: number) => void;
      }) => React.ReactNode)
    | null;
  onNumbers: () => void;
  onClose: () => void;
}

/** The whole screen for the film, with a still of its opening until it is ready. */
export function FilmStage({ children, onNumbers, onClose }: FilmStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0.06);
  const [wanted, setWanted] = useState(false);
  const ready = progress >= 1;
  usePageBehind();
  useEffect(() => {
    stageRef.current?.focus({ preventScroll: true });
  }, [ready]);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (ready) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [ready]);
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
      <div inert={!ready} aria-hidden={!ready} className="absolute inset-0">
        {children?.({ autoStart: wanted, onProgress: setProgress })}
      </div>
      <Opening
        progress={progress}
        wanted={wanted}
        onStart={() => {
          setWanted(true);
        }}
        onNumbers={onNumbers}
        onClose={onClose}
      />
    </div>,
    document.body,
  );
}
