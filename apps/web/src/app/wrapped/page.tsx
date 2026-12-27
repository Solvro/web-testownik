import { redirect } from "next/navigation";

import { currentEdition, withSearchParameters } from "./editions";

// Temporary (307) on purpose: the target changes with every edition.
export default async function WrappedPage({
  searchParams,
}: PageProps<"/wrapped">) {
  // Reading the query first makes this run per request, not at build time.
  const parameters = await searchParams;
  redirect(withSearchParameters(currentEdition().path, parameters));
}
