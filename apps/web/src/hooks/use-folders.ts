import type { QueryClient, UseQueryOptions } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import type { Folder, Library } from "@testownik/core/quiz/types";

import { getFolderService } from "@/services";

export const folderQueryKeys = {
  folders: ["user-folders"] as const,
  libraryAll: ["library"] as const,
  library: (folderId?: string) => ["library", folderId ?? "root"] as const,
};

export function useUserFolders(
  props?: Omit<UseQueryOptions<Folder[]>, "queryKey" | "queryFn">,
) {
  return useQuery({
    queryKey: folderQueryKeys.folders,
    queryFn: async () => getFolderService().getFolders(),
    refetchOnWindowFocus: false,
    retry: 1,
    ...props,
  });
}

export function useLibrary(
  folderId?: string,
  props?: Omit<UseQueryOptions<Library>, "queryKey" | "queryFn">,
) {
  return useQuery({
    queryKey: folderQueryKeys.library(folderId),
    queryFn: async () => getFolderService().getLibrary(folderId),
    refetchOnWindowFocus: false,
    retry: 1,
    ...props,
  });
}

/**
 * Refetch everything that lists the user's quizzes or folders, after a quiz
 * or folder was created, moved or deleted.
 */
export async function invalidateLibrary(
  queryClient: QueryClient,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["user-quizzes"] }),
    queryClient.invalidateQueries({ queryKey: folderQueryKeys.folders }),
    queryClient.invalidateQueries({ queryKey: folderQueryKeys.libraryAll }),
    queryClient.invalidateQueries({ queryKey: ["last-used-quizzes"] }),
  ]);
}
