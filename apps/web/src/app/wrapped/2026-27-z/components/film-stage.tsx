"use client";

import type { StaticImageData } from "next/image";
import Image from "next/image";
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import LogoFull from "@/assets/logo-full.svg";

import { SEASON } from "../story/captions";

const SNOW = "#e9e7e2";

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

/** The whole screen for the film. Without children it is still loading. */
export function FilmStage({ children }: { children?: React.ReactNode }) {
  const stageRef = useRef<HTMLDivElement>(null);
  usePageBehind();
  useEffect(() => {
    stageRef.current?.focus({ preventScroll: true });
  }, []);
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
      {children ?? (
        // Where the film shows them too, so that nothing jumps.
        <div
          role="status"
          className="absolute inset-x-[6%] top-[64%] grid justify-items-center gap-4 text-center landscape:top-[70%] [@media(max-height:480px)]:top-[66%] [@media(max-height:480px)]:gap-1.5"
        >
          <Image
            src={LogoFull as StaticImageData}
            alt="Testownik"
            className="h-9 w-auto landscape:h-11 [@media(max-height:480px)]:h-7"
          />
          <p className="text-2xl leading-snug font-semibold landscape:text-3xl [@media(max-height:480px)]:text-xl">
            {SEASON}
          </p>
          <span className="sr-only">Wczytywanie filmu</span>
        </div>
      )}
    </div>,
    document.body,
  );
}
