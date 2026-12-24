"use client";

import { useAppFeedback } from "./feedback-context";

/** Ends the sentence "Jeśli to błąd, możesz…". */
export function ReportProblemLink({ className }: { className?: string }) {
  const feedback = useAppFeedback();

  if (feedback.isEnabled) {
    return (
      <button
        type="button"
        className="hover:text-primary underline underline-offset-4"
        onClick={feedback.open}
      >
        wysłać nam zgłoszenie
      </button>
    );
  }

  return (
    <>
      utworzyć zgłoszenie na{" "}
      <a
        href="https://github.com/solvro/web-testownik/issues"
        target="_blank"
        rel="noreferrer"
        className={className}
      >
        GitHubie
      </a>
    </>
  );
}
