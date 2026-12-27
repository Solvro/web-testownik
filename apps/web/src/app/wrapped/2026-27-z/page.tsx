import type { Metadata } from "next";

import { WrappedExperience } from "./components/wrapped-experience";
import { STILLS } from "./story/still";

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
      {STILLS.map(({ src, media }) => (
        <link key={src} rel="preload" as="image" href={src} media={media} />
      ))}
      <WrappedExperience />
    </>
  );
}
