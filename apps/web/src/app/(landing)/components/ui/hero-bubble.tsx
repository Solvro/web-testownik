"use client";

import type { ReactNode } from "react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Bubble } from "@/app/(landing)/canvasui/canvas-bubble";
import type { LensFrame } from "@/app/(landing)/canvasui/canvas-bubble";

import { useSupportsHtmlInCanvas } from "../hooks/use-html-in-canvas";
import {
  useHasFinePointer,
  usePrefersReducedMotion,
} from "../hooks/use-prefers-reduced-motion";
import {
  getSatelliteHovered,
  subscribeSatelliteHover,
} from "../satellite-hover";

/** True once the browser has had a quiet moment after the first render. */
function useIsIdle(): boolean {
  const [isIdle, setIsIdle] = useState(false);
  useEffect(() => {
    const settle = (): void => {
      setIsIdle(true);
    };
    // Safari has no idle callbacks.
    if (typeof window.requestIdleCallback !== "function") {
      const timeout = window.setTimeout(settle, 1000);
      return () => {
        window.clearTimeout(timeout);
      };
    }
    const handle = window.requestIdleCallback(settle);
    return () => {
      window.cancelIdleCallback(handle);
    };
  }, []);
  return isIdle;
}

/**
 * CanvasUI's droplet lens over the hero header and copy. The copy itself is
 * plain DOM; the lens refracts a second, hidden render of it, so it can come
 * and go without a visible change. html-in-canvas cannot host a nested WebGL
 * canvas, so the device scene is a sibling above it.
 *
 * There is no lens without a fine pointer, with reduced motion, without
 * html-in-canvas or WebGL2, or on a machine too slow for it.
 */
export function HeroBubble({
  children,
  captureOnly,
  className,
  onRender,
}: {
  children: ReactNode;
  /** What only the droplet sees, such as the fixed header passing below it. */
  captureOnly?: ReactNode;
  className?: string;
  /** After each droplet frame, with its canvas still readable. */
  onRender?: (lens: LensFrame | null) => void;
}): React.JSX.Element {
  const stageReference = useRef<HTMLDivElement>(null);
  const hasFinePointer = useHasFinePointer();
  const prefersReducedMotion = usePrefersReducedMotion();
  const supportsHtmlInCanvas = useSupportsHtmlInCanvas();
  const isIdle = useIsIdle();
  const [isUnavailable, setIsUnavailable] = useState(false);
  const isEnabled =
    hasFinePointer &&
    !prefersReducedMotion &&
    supportsHtmlInCanvas &&
    isIdle &&
    !isUnavailable;
  const compact = useSyncExternalStore(
    subscribeSatelliteHover,
    getSatelliteHovered,
    () => false,
  );

  return (
    <div
      ref={stageReference}
      className={className}
      style={{ position: "relative" }}
    >
      <div
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          overflow: "hidden",
        }}
      >
        {children}
      </div>
      {isEnabled ? (
        <Bubble
          stageRef={stageReference}
          onUnavailable={() => {
            setIsUnavailable(true);
          }}
          onRender={onRender}
          size={compact ? 16 : 30}
          trail={compact ? 6 : 24}
        >
          {captureOnly}
          {children}
        </Bubble>
      ) : null}
    </div>
  );
}
