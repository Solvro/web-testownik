import type { Metadata } from "next";

import { WrappedExperience } from "./components/wrapped-experience";

const description = "Twój semestr w Testowniku, widziany z daleka.";

export const metadata: Metadata = {
  title: "Wrapped",
  description,
  openGraph: {
    title: "Testownik Wrapped, zima 2026/27",
    description,
    type: "website",
    locale: "pl_PL",
  },
};

export default function WrappedPage() {
  return <WrappedExperience />;
}
