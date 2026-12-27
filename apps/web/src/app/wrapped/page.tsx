import { redirect } from "next/navigation";

import { CURRENT_EDITION, withSearchParameters } from "./editions";

// Temporary (307) on purpose: the target changes with every edition.
export default async function WrappedPage({
  searchParams,
}: PageProps<"/wrapped">) {
  redirect(withSearchParameters(CURRENT_EDITION.path, await searchParams));
}
