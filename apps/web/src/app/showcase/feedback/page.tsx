import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { env } from "@/env";

import { FeedbackPlaygroundClient } from "./client";

export const metadata: Metadata = {
  title: "Playground zgłoszeń",
  robots: "noindex, nofollow",
};

export default function FeedbackPlaygroundPage() {
  if (env.NODE_ENV === "production" && !env.FEEDBACK_PLAYGROUND) {
    notFound();
  }
  return <FeedbackPlaygroundClient />;
}
