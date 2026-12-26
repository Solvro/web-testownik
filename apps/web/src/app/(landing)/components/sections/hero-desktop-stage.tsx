"use client";

import Image from "next/image";
import { useEffect, useEffectEvent, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { LensFrame } from "../../canvasui/canvas-bubble";
import { cappedDevicePixelRatio } from "../../canvasui/runtime/webgl";
import { HERO_PROGRESS, attachHeroProgress } from "../hero-progress";
import { wordmarkDark, wordmarkLight } from "../logos";
import { DeviceScene } from "../scene/device-scene";
import { HeroBubble } from "../ui/hero-bubble";
import { HeroBadges } from "./hero-badges";
import { HeroFade } from "./hero-fade";
import { HeroScrollHint } from "./hero-scroll-hint";

const openLogoStyle: CSSProperties = {
  opacity: `clamp(0, calc((${HERO_PROGRESS} - 0.6) * 6), 1)`,
  transform: `translate(-50%, calc((1 - ${HERO_PROGRESS}) * 1.5rem)) scale(calc(0.96 + ${HERO_PROGRESS} * 0.04))`,
};

/**
 * The hero at `lg` and above: the Bubble, the WebGL device scene and what reads
 * the scroll progress. Loaded lazily, so smaller viewports never download it.
 * `children` (the shared copy) render inside the Bubble so the
 * droplet refracts them.
 */
export function HeroDesktopStage({
  children,
  captureNav,
  isStatic,
  onUnavailable,
  onRestored,
  onReady,
}: {
  children: ReactNode;
  /** The header copy, for the droplet only. */
  captureNav?: ReactNode;
  isStatic: boolean;
  onUnavailable: () => void;
  onRestored: () => void;
  onReady: () => void;
}): React.JSX.Element {
  const resetFallback = useEffectEvent(onRestored);
  const lensStripReference = useRef<HTMLCanvasElement>(null);
  const isStripUsed = useRef(false);
  // The droplet canvas sits under the fixed header, so the header can stay
  // above the device layer in every frame. What reaches the header is copied
  // to a canvas above it, so the droplet still passes over the bar.
  const copyLensStrip = (lens: LensFrame | null): void => {
    const strip = lensStripReference.current;
    if (strip === null) {
      return;
    }
    const isNear = lens !== null && lens.top < strip.clientHeight;
    if (!isNear && !isStripUsed.current) {
      return;
    }
    const context = strip.getContext("2d");
    if (context === null) {
      return;
    }
    isStripUsed.current = isNear;
    if (lens === null || !isNear) {
      context.clearRect(0, 0, strip.width, strip.height);
      return;
    }
    const ratio = cappedDevicePixelRatio();
    const width = Math.round(strip.clientWidth * ratio);
    const height = Math.round(strip.clientHeight * ratio);
    if (strip.width === width && strip.height === height) {
      context.clearRect(0, 0, width, height);
    } else {
      strip.width = width;
      strip.height = height;
    }
    context.drawImage(
      lens.canvas,
      lens.left * ratio,
      lens.top * ratio,
      lens.width * ratio,
      lens.height * ratio,
    );
  };
  useEffect(() => {
    // A new desktop scene gets a fresh chance after a mobile viewport visit.
    // DeviceStack retains the page-wide creation-failure budget.
    resetFallback();
  }, []);

  return (
    <>
      {/*
       * Not a stacking context of its own: landing.css layers its droplet
       * canvas under the fixed header, beneath the device layer.
       */}
      <HeroBubble
        className="lp-bubble-stage absolute! inset-0"
        captureOnly={captureNav}
        onRender={copyLensStrip}
      >
        {/* Over the grid, beneath the copy and the scroll hint. */}
        <HeroFade />
        {/* Keep the copy mounted across context loss and restoration. */}
        <div
          className={
            isStatic
              ? "grid h-full grid-rows-[auto_minmax(0,1fr)] gap-6 pt-[calc(5.3rem+clamp(2rem,5vh,4rem))] pb-16"
              : "contents"
          }
        >
          {children}
          {isStatic ? (
            <div className="relative min-h-0" data-hero-static-visual>
              <HeroBadges isStatic />
              <Image
                src="/models/testownik-device-stack-open-light-v1.webp"
                alt=""
                fill
                sizes="100vw"
                className="object-contain dark:hidden"
              />
              <Image
                src="/models/testownik-device-stack-open-dark-v1.webp"
                alt=""
                fill
                sizes="100vw"
                className="hidden object-contain dark:block"
              />
            </div>
          ) : null}
        </div>

        <div className="absolute inset-x-0 top-[5.3rem] bottom-0">
          {isStatic ? null : <HeroBadges />}

          {isStatic ? null : (
            <div
              aria-hidden="true"
              data-hero-progress
              ref={attachHeroProgress}
              style={openLogoStyle}
              className="lp-hero-open-logo absolute top-[clamp(5.5rem,10vh,8rem)] left-1/2 z-6 w-[clamp(13rem,17vw,20rem)]"
            >
              <Image
                src={wordmarkLight}
                alt=""
                className="block h-auto w-full dark:hidden"
              />
              <Image
                src={wordmarkDark}
                alt=""
                className="hidden h-auto w-full dark:block"
              />
            </div>
          )}

          {isStatic ? null : <HeroScrollHint />}
        </div>
      </HeroBubble>

      {/* The droplet over the header: 5.3rem is the header's hero height at `lg`. */}
      <canvas
        ref={lensStripReference}
        data-hero-lens-strip
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-90 h-[5.3rem] w-full"
      />

      {/*
       * Outside the Bubble: html-in-canvas cannot host a nested WebGL canvas
       * and would rasterise the device screens. Kept mounted while hidden so
       * its context-restoration listener can return to the live hero.
       */}
      <div
        aria-hidden={isStatic ? true : undefined}
        className={cn(
          "pointer-events-none absolute inset-x-0 top-[5.3rem] bottom-0 z-70",
          isStatic && "invisible",
        )}
      >
        <DeviceScene
          isStatic={isStatic}
          onUnavailable={onUnavailable}
          onRestored={onRestored}
          onReady={onReady}
        />
      </div>
    </>
  );
}
