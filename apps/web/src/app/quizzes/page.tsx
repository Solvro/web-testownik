import { HydrationBoundary, dehydrate } from "@tanstack/react-query";
import type { Metadata } from "next";
import { cookies } from "next/headers";

import { folderQueryKeys } from "@/hooks/use-folders";
import { API_URL } from "@/lib/api";
import { AUTH_COOKIES } from "@/lib/auth/constants";
import { getServerCurrentUser } from "@/lib/auth/utils.server";
import { getQueryClient } from "@/lib/query-client";
import { FolderService } from "@/services/folder.service";
import { QuizService } from "@/services/quiz.service";

import { QuizzesPageClient } from "./client";

export const metadata: Metadata = {
  title: "Twoje quizy",
};

export default async function QuizzesPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string | string[];
    folderId?: string | string[];
  }>;
}) {
  const { tab, folderId } = await searchParams;
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(AUTH_COOKIES.ACCESS_TOKEN)?.value;

  const user = await getServerCurrentUser();

  const queryClient = getQueryClient();

  if (accessToken !== undefined && accessToken !== "") {
    const quizService = new QuizService(API_URL, {}, accessToken);
    const folderService = new FolderService(API_URL, {}, accessToken);
    const openFolderId = typeof folderId === "string" ? folderId : undefined;

    await Promise.all([
      queryClient.prefetchQuery({
        queryKey: ["user-quizzes"],
        queryFn: async () => quizService.getQuizzes(),
      }),
      queryClient.prefetchQuery({
        queryKey: folderQueryKeys.folders,
        queryFn: async () => folderService.getFolders(),
      }),
      tab === undefined
        ? queryClient.prefetchQuery({
            queryKey: folderQueryKeys.library(openFolderId),
            queryFn: async () => folderService.getLibrary(openFolderId),
          })
        : undefined,
      queryClient.prefetchQuery({
        queryKey: ["shared-quizzes"],
        queryFn: async () => quizService.getSharedQuizzes(),
      }),
    ]);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <QuizzesPageClient userId={user?.user_id} />
    </HydrationBoundary>
  );
}
