import type { Metadata } from "next";

import { WrappedExperience } from "./components/wrapped-experience";
import { STILL } from "./story/still";

const description =
  "Godziny nauki, odpowiedzi i quizy z semestru zimowego 2026/27.";

export const metadata: Metadata = {
  title: "Wrapped",
  description,
  openGraph: {
    title: "Testownik Wrapped, semestr zimowy 2026/27",
    description,
    type: "website",
    locale: "pl_PL",
  },
};

export default function WrappedPage() {
  return (
    <>
      <link
        rel="preload"
        as="image"
        href={STILL.phone}
        media="(orientation: portrait)"
      />
      <link
        rel="preload"
        as="image"
        href={STILL.desktop}
        media="(orientation: landscape)"
      />
      <WrappedExperience />
    </>
  );
}
