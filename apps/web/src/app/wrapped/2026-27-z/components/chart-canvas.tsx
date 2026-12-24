"use client";

import { useEffect, useRef } from "react";

import { drawChart } from "../atlas/chart";
import type { Semester } from "../story/semester";

interface Placement {
  width: number;
  height: number;
  x: number;
  y: number;
  radius: number;
}

/** The star chart, drawn once per size. */
export function ChartCanvas({
  semester,
  place,
  label,
  className,
}: {
  semester: Semester;
  /** Where the disc goes for a canvas of this size. */
  place: (width: number, height: number) => Omit<Placement, "width" | "height">;
  label: string;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas === null || context == null) {
      return;
    }
    let drawn = "";
    let isGone = false;
    const draw = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      const size = `${width.toString()}x${height.toString()}`;
      if (width === 0 || height === 0 || size === drawn) {
        return;
      }
      drawn = size;
      const scale = Math.min(window.devicePixelRatio, 2);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context.scale(scale, scale);
      drawChart(context, semester, {
        ...place(width, height),
        font: getComputedStyle(canvas).fontFamily,
      });
    };
    const observer = new ResizeObserver(draw);
    // Observing reports the first size too, so nothing is drawn before the font.
    void document.fonts.ready.then(() => {
      if (!isGone) {
        observer.observe(canvas);
      }
    });
    return () => {
      isGone = true;
      observer.disconnect();
    };
  }, [semester, place]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      className={className}
    />
  );
}
