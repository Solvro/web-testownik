import { redirect } from "next/navigation";

import { SUMMER_2026, withSearchParameters } from "../editions";

export default async function GlobalWrappedPage({
  searchParams,
}: PageProps<"/wrapped/global">) {
  redirect(
    withSearchParameters(`${SUMMER_2026.path}/global`, await searchParams),
  );
}
