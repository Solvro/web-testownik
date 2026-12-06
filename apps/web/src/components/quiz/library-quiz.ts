import type {
  AccessLevel,
  LibraryQuizItem,
  QuizMetadata,
} from "@testownik/core/quiz/types";
import { createContext } from "react";
import type { MouseEvent } from "react";

/**
 * What a quiz card needs. `QuizMetadata` fits as is; a library item only
 * carries the visibility and last use when the quiz is also in the user's
 * quiz list.
 */
export interface LibraryQuiz {
  id: string;
  title: string;
  description?: string | null;
  visibility?: AccessLevel;
  can_edit?: boolean;
  created_at?: string;
  last_used_at?: string | null;
  archived_at?: string | null;
  deleted_at?: string | null;
}

/**
 * Prefix for the view transition names of the cards in one grid. Tabs can
 * show the same quiz or folder, and the leaving tab stays mounted for a moment,
 * so the names must differ per tab.
 */
export const LibraryScopeContext = createContext("library");

export type LibraryQuizStatus = "active" | "archived" | "deleted";

export function toLibraryQuiz(
  item: LibraryQuizItem,
  metadata?: QuizMetadata,
): LibraryQuiz {
  return {
    ...metadata,
    id: item.id,
    title: item.name,
    description: item.description,
    can_edit: item.can_edit,
    created_at: item.created_at,
    archived_at: item.archived_at,
    deleted_at: item.deleted_at,
  };
}

export function getLibraryQuizStatus(quiz: LibraryQuiz): LibraryQuizStatus {
  if (quiz.deleted_at != null) {
    return "deleted";
  }
  if (quiz.archived_at != null) {
    return "archived";
  }
  return "active";
}

/**
 * Whether a click on a card should open it: not one on its menu button, nor
 * one on the menu itself, which renders in a portal but still bubbles here.
 */
export function isCardClick(event: MouseEvent<HTMLElement>): boolean {
  return (
    event.target instanceof Element &&
    event.currentTarget.contains(event.target) &&
    event.target.closest("[data-card-menu]") === null
  );
}
