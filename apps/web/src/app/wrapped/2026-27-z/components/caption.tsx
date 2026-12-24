import { cn } from "@/lib/utils";

import type { Caption } from "../story/captions";

/** One large number with its unit, then one sentence and a quieter note. */
export function CaptionText({
  caption: { figure, unit, text, note },
  figureRef,
  className,
  noteClassName,
}: {
  caption: Caption;
  /** The digits, for counting up. Screen readers always get the final number. */
  figureRef?: React.Ref<HTMLSpanElement>;
  className?: string;
  noteClassName?: string;
}) {
  return (
    <div className={cn("@container w-full", className)}>
      {figure === undefined ? null : (
        <p className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="sr-only">{figure}</span>
          <span
            ref={figureRef}
            aria-hidden
            className="winter-figure whitespace-nowrap"
            style={
              {
                "--characters": Math.max(3, figure.length),
                // Counting up must not move the unit.
                minWidth: `${(figure.length * 0.58).toString()}em`,
              } as React.CSSProperties
            }
          >
            {figure}
          </span>
          {unit === undefined ? null : (
            <span className="text-2xl leading-tight font-semibold lg:text-[2rem]">
              {unit}
            </span>
          )}
        </p>
      )}
      <p className="max-w-[34ch] text-xl leading-snug font-medium text-pretty lg:text-[1.8125rem]">
        {text}
      </p>
      {note === undefined ? null : (
        <p
          className={cn(
            "mt-2 max-w-[48ch] text-base leading-snug text-pretty lg:text-[1.3125rem]",
            noteClassName,
          )}
        >
          {note}
        </p>
      )}
    </div>
  );
}
