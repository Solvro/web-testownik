import { notFound } from "next/navigation";

import { people } from "../../../2026-27-z/test-data/reports";
import { Stage } from "./stage";

/** Preview with made-up reports: /wrapped/films/niebo/typical */
export default async function FilmPage({
  params,
}: {
  params: Promise<{ person: string }>;
}) {
  const { person } = await params;
  if (!(person in people)) {
    notFound();
  }
  return <Stage person={person as keyof typeof people} />;
}
