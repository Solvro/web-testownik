import { useQueryClient } from "@tanstack/react-query";
import { folderContainsQuizzes } from "@testownik/core/quiz/folders";
import type { Folder, Library } from "@testownik/core/quiz/types";
import { toast } from "sonner";

import { folderQueryKeys, invalidateLibrary } from "@/hooks/use-folders";
import { getFolderErrorMessage } from "@/lib/folder-errors";
import { getFolderService, getQuizService } from "@/services";

/**
 * Every change to the library: each one reports its outcome in a toast and
 * refetches the lists, and resolves to whether it went through.
 */
export function useLibraryActions() {
  const queryClient = useQueryClient();

  /** Drops an item from every cached folder before the server confirms. */
  const hideFromLibraries = (itemId: string) => {
    queryClient.setQueriesData<Library>(
      { queryKey: folderQueryKeys.libraryAll },
      (library) =>
        library === undefined
          ? library
          : {
              ...library,
              items: library.items.filter((item) => item.id !== itemId),
            },
    );
  };

  const run = async (
    action: () => Promise<unknown>,
    success: string,
    describeError: (error: unknown) => string,
  ): Promise<boolean> => {
    try {
      await action();
      toast.success(success);
      return true;
    } catch (error) {
      console.error(error);
      toast.error(describeError(error));
      return false;
    } finally {
      await invalidateLibrary(queryClient);
    }
  };

  const moveQuiz = async (quizId: string, folderId: string | null) => {
    hideFromLibraries(quizId);
    return run(
      async () => getQuizService().moveQuizToFolder(quizId, folderId),
      "Przeniesiono quiz.",
      (error) => getFolderErrorMessage(error, "Nie udało się przenieść quizu."),
    );
  };

  const archiveQuiz = async (quizId: string) => {
    hideFromLibraries(quizId);
    return run(
      async () => getQuizService().archiveQuiz(quizId),
      "Quiz został zarchiwizowany.",
      (error) =>
        getFolderErrorMessage(error, "Nie udało się zarchiwizować quizu."),
    );
  };

  /** Archived quizzes go back to the root folder. */
  const unarchiveQuiz = async (quizId: string) => {
    hideFromLibraries(quizId);
    return run(
      async () => getQuizService().moveQuizToFolder(quizId, null),
      "Przywrócono quiz do biblioteki.",
      (error) =>
        getFolderErrorMessage(error, "Nie udało się przywrócić quizu."),
    );
  };

  const restoreQuiz = async (quizId: string) => {
    hideFromLibraries(quizId);
    return run(
      async () => getQuizService().restoreQuiz(quizId),
      "Przywrócono quiz do biblioteki.",
      (error) =>
        getFolderErrorMessage(error, "Nie udało się przywrócić quizu."),
    );
  };

  /** Moves the quiz to the trash, or deletes it for good from there. */
  const deleteQuiz = async (quizId: string, permanently: boolean) => {
    hideFromLibraries(quizId);
    return run(
      async () => getQuizService().deleteQuiz(quizId),
      permanently
        ? "Quiz został trwale usunięty."
        : "Przeniesiono quiz do kosza.",
      (error) => getFolderErrorMessage(error, "Nie udało się usunąć quizu."),
    );
  };

  const createFolder = async (name: string, parentId: string | null) =>
    run(
      async () =>
        getFolderService().createFolder({
          name: name.trim(),
          parent: parentId,
        }),
      "Utworzono folder.",
      (error) =>
        getFolderErrorMessage(error, "Nie udało się utworzyć folderu."),
    );

  const renameFolder = async (folderId: string, name: string) =>
    run(
      async () =>
        getFolderService().updateFolder(folderId, { name: name.trim() }),
      "Zmieniono nazwę folderu.",
      (error) =>
        getFolderErrorMessage(error, "Nie udało się zmienić nazwy folderu."),
    );

  const moveFolder = async (folderId: string, parentId: string) => {
    hideFromLibraries(folderId);
    return run(
      async () => getFolderService().moveFolder(folderId, parentId),
      "Przeniesiono folder.",
      (error) =>
        getFolderErrorMessage(error, "Nie udało się przenieść folderu."),
    );
  };

  /**
   * The backend cannot delete a folder that still holds quizzes, so that is
   * caught here before the request.
   */
  const deleteFolder = async (folderId: string, folders: Folder[]) => {
    if (folderContainsQuizzes(folders, folderId)) {
      toast.error(
        "Folder nie jest pusty. Przenieś lub usuń quizy, które się w nim znajdują.",
      );
      return false;
    }
    hideFromLibraries(folderId);
    return run(
      async () => getFolderService().deleteFolder(folderId),
      "Usunięto folder.",
      (error) => getFolderErrorMessage(error, "Nie udało się usunąć folderu."),
    );
  };

  return {
    moveQuiz,
    archiveQuiz,
    unarchiveQuiz,
    restoreQuiz,
    deleteQuiz,
    createFolder,
    renameFolder,
    moveFolder,
    deleteFolder,
  };
}
