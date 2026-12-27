"use client";

import dynamic from "next/dynamic";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { formatQuizTime } from "../story/captions";
import type { Semester } from "../story/semester";

// Formulas need a large library; most questions do not.
const MarkdownRenderer = dynamic(async () =>
  import("@/components/markdown-renderer").then(
    (module) => module.MarkdownRenderer,
  ),
);

/** Up to five quizzes, the longest first, with bars that compare their time. */
export function QuizList({
  quizzes,
  hideNames,
}: {
  quizzes: Semester["quizzes"];
  hideNames: boolean;
}) {
  const longest = Math.max(...quizzes.map(({ seconds }) => seconds));
  return (
    <ol className="grid gap-5">
      {quizzes.map(({ name, seconds }, index) => (
        // The list never changes its order, and two quizzes can share a name.
        // eslint-disable-next-line react/no-array-index-key
        <li key={index}>
          <p
            className="line-clamp-2 text-lg leading-snug wrap-anywhere"
            title={hideNames ? undefined : name}
          >
            {hideNames ? `Quiz ${(index + 1).toString()}` : name}
          </p>
          <p className="mt-1 flex items-center gap-3">
            <span
              aria-hidden
              className={cn(
                "h-3 min-w-1 rounded-r-sm",
                index === 0 ? "bg-(--ink)" : "bg-(--shadow)",
              )}
              // The longest one leaves room for its time.
              style={{
                width: `calc((100% - 10.5rem) * ${(seconds / longest).toFixed(3)})`,
              }}
            />
            <span className="font-semibold whitespace-nowrap">
              {formatQuizTime(seconds)}
            </span>
          </p>
        </li>
      ))}
    </ol>
  );
}

export function HardestQuestion({
  hardest,
  hideNames,
  className,
}: {
  hardest: NonNullable<Semester["hardest"]>;
  hideNames: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (hideNames) {
    return (
      <p className={cn("text-lg", className)}>Treść i nazwa quizu są ukryte.</p>
    );
  }
  // Without its picture the question would make no sense.
  if (hardest.image !== null && failed) {
    return (
      <p className={cn("text-lg wrap-anywhere", className)}>
        Pytanie z obrazkiem z quizu „{hardest.quiz}”
      </p>
    );
  }
  return (
    <figure className={className}>
      <blockquote>
        <MarkdownRenderer className="text-[length:inherit] leading-snug wrap-anywhere text-inherit [&_*]:text-inherit [&_p]:my-0 [&_pre]:mx-auto [&_pre]:my-2 [&_pre]:max-h-[14dvh] [&_pre]:w-fit [&_pre]:max-w-full [&_pre]:overflow-hidden [&_pre]:rounded-md [&_pre]:border [&_pre]:border-current/20 [&_pre]:bg-white/40 [&_pre]:px-3 [&_pre]:py-1.5 [&_pre]:text-left [&_pre]:text-[.8em]">
          {hardest.text}
        </MarkdownRenderer>
      </blockquote>
      {hardest.image === null ? null : (
        // Uploaded by users, any host and any size.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={hardest.image}
          alt="Ilustracja do pytania"
          className="mt-4 max-h-80 max-w-full rounded-md"
          onError={() => {
            setFailed(true);
          }}
        />
      )}
      <figcaption className="mt-3 line-clamp-2 text-base wrap-anywhere text-(--ink-soft)">
        {hardest.quiz}
      </figcaption>
    </figure>
  );
}
