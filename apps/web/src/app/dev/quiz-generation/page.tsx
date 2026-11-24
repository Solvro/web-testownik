import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { QuizGenerationLabClient } from "./client";

export const metadata: Metadata = {
  title: "Generowanie quizu z PDF (dev)",
  robots: { index: false },
};

/**
 * Throwaway page for trying the background PDF-to-quiz generation locally.
 * It only exists in development builds.
 */
export default function QuizGenerationLabPage() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }
  return <QuizGenerationLabClient />;
}
