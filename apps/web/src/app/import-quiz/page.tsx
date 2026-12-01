import type { Metadata } from "next";

import { ImportQuizPageClient } from "./client";

export const metadata: Metadata = {
  title: "Importuj quiz",
};

export default async function ImportQuizPage({
  searchParams,
}: {
  searchParams: Promise<{ folderId?: string | string[] }>;
}) {
  const { folderId } = await searchParams;
  return (
    <ImportQuizPageClient
      initialFolderId={typeof folderId === "string" ? folderId : null}
    />
  );
}
