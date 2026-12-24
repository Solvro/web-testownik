"use client";

import dynamic from "next/dynamic";

import { cn } from "@/lib/utils";

import { quizTime } from "../story/captions";
import type { Semester } from "../story/semester";

// Formulas need a large library; most of the film does not.
const MarkdownRenderer = dynamic(async () =>
  import("@/components/markdown-renderer").then(
    (module) => module.MarkdownRenderer,
  ),
);

/** Up to five quizzes, the longest first. */
export function QuizList({
  quizzes,
  hideNames,
  className,
  itemStyle,
}: {
  quizzes: Semester["quizzes"];
  hideNames: boolean;
  className?: string;
  itemStyle?: (index: number) => React.CSSProperties;
}) {
  return (
    <ol className={cn("grid gap-2.5", className)}>
      {quizzes.map(({ name, seconds }, index) => (
        <li
          // The list never changes its order, and two quizzes can share a name.
          // eslint-disable-next-line react/no-array-index-key
          key={index}
          className="flex items-baseline justify-between gap-4 text-lg leading-snug"
          style={itemStyle?.(index)}
        >
          <span
            className="line-clamp-2 min-w-0 wrap-anywhere"
            title={hideNames ? undefined : name}
          >
            {hideNames ? `Quiz ${(index + 1).toString()}` : name}
          </span>
          <span className="shrink-0 font-semibold tabular-nums">
            {quizTime(seconds)}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function HardestQuestion({
  hardest,
  hideNames,
  className,
  children,
}: {
  hardest: NonNullable<Semester["hardest"]>;
  hideNames: boolean;
  className?: string;
  /** The image, where there is room for one. */
  children?: React.ReactNode;
}) {
  if (hideNames) {
    return (
      <p className={cn("text-lg", className)}>Treść i nazwa quizu są ukryte.</p>
    );
  }
  return (
    <figure className={className}>
      <blockquote>
        <MarkdownRenderer className="text-lg leading-snug wrap-anywhere text-inherit [&_*]:text-inherit [&_p]:my-0">
          {hardest.text}
        </MarkdownRenderer>
      </blockquote>
      {children}
      <figcaption className="mt-1.5 line-clamp-2 text-base wrap-anywhere opacity-80">
        Quiz: {hardest.quiz}
      </figcaption>
    </figure>
  );
}
