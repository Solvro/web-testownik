import type { LibraryFolderItem } from "@testownik/core/quiz/types";

import type { LibraryQuiz } from "./library-quiz";

export type LibrarySortKey =
  | "name-asc"
  | "name-desc"
  | "newest"
  | "oldest"
  | "last-used";

export const DEFAULT_LIBRARY_SORT_KEY: LibrarySortKey = "last-used";

const collator = new Intl.Collator("pl-PL", {
  numeric: true,
  sensitivity: "base",
});

const toTime = (date: string | null | undefined): number =>
  date == null ? 0 : new Date(date).getTime();

function compareBy(
  left: { label: string; created: number; lastUsed: number },
  right: { label: string; created: number; lastUsed: number },
  key: LibrarySortKey,
): number {
  switch (key) {
    case "name-asc": {
      return collator.compare(left.label, right.label);
    }
    case "name-desc": {
      return collator.compare(right.label, left.label);
    }
    case "newest": {
      return right.created - left.created;
    }
    case "oldest": {
      return left.created - right.created;
    }
    case "last-used": {
      return right.lastUsed - left.lastUsed;
    }
  }
}

const quizSortFields = (quiz: LibraryQuiz) => {
  const created = toTime(quiz.created_at);
  return {
    label: quiz.title,
    created,
    lastUsed: quiz.last_used_at == null ? created : toTime(quiz.last_used_at),
  };
};

const folderSortFields = (folder: LibraryFolderItem) => {
  const created = toTime(folder.created_at);
  return { label: folder.name, created, lastUsed: created };
};

export function sortLibraryQuizzes<T extends LibraryQuiz>(
  quizzes: T[],
  key: LibrarySortKey,
): T[] {
  return quizzes.toSorted((left, right) =>
    compareBy(quizSortFields(left), quizSortFields(right), key),
  );
}

export function sortLibraryFolders(
  folders: LibraryFolderItem[],
  key: LibrarySortKey,
): LibraryFolderItem[] {
  return folders.toSorted((left, right) =>
    compareBy(folderSortFields(left), folderSortFields(right), key),
  );
}
