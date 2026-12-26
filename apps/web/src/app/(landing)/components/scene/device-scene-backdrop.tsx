import type { CSSProperties } from "react";

import { HERO_PROGRESS, attachHeroProgress } from "../hero-progress";

/** The falloff of a 90 px Gaussian blur across a straight edge 11rem in. */
const FALLOFF = [
  [0, "0rem"],
  [0.16, "5.5rem"],
  [0.5, "11rem"],
  [0.84, "16.5rem"],
  [0.975, "22rem"],
] as const;

/**
 * Both ends of `FALLOFF` as gradient stops. A real `filter: blur()` this wide
 * is recomputed whenever anything over or under the glow moves.
 */
function blurredEdges(color: (alpha: number) => string): string {
  return [
    ...FALLOFF.map(([alpha, at]) => `${color(alpha)} ${at}`),
    ...FALLOFF.toReversed().map(
      ([alpha, at]) => `${color(alpha)} calc(100% - ${at})`,
    ),
  ].join(", ");
}

const glowPaint: CSSProperties = {
  backgroundImage: `linear-gradient(to right, ${blurredEdges(
    (alpha) =>
      `color-mix(in oklab, var(--primary) ${String(alpha * 16)}%, transparent)`,
  )})`,
  maskImage: `linear-gradient(to bottom, ${blurredEdges(
    (alpha) => `rgb(0 0 0 / ${String(alpha)})`,
  )})`,
};

const glowStyle: CSSProperties = {
  opacity: `calc(0.16 + ${HERO_PROGRESS} * 0.2)`,
  transform: `translate(-50%, -50%) scale(calc(0.86 + ${HERO_PROGRESS} * 0.16))`,
};

/** The static hero renders it at the closed pose, so it is there from first paint. */
export function DeviceSceneBackdrop({
  isStatic,
}: {
  isStatic: boolean;
}): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      data-hero-progress={isStatic ? undefined : true}
      ref={isStatic ? undefined : attachHeroProgress}
      style={
        isStatic
          ? { opacity: 0.16, transform: "translate(-50%, -50%) scale(0.86)" }
          : glowStyle
      }
      className="absolute top-[63%] left-[56%] hidden h-[47rem] w-[calc(min(74vw,72rem)+22rem)] lg:block"
    >
      <div className="size-full" style={glowPaint} />
    </div>
  );
}
