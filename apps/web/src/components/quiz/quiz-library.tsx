"use client";

import { DragDropProvider } from "@dnd-kit/react";
import type { LibraryFolderItem } from "@testownik/core/quiz/types";
import type { ReactNode } from "react";
import { ViewTransition } from "react";

import { LibraryScopeContext } from "./library-quiz";
import type { LibraryQuiz } from "./library-quiz";

interface QuizLibraryGridProps {
  /** Unique per tab; prefixes the cards' view transition names. */
  scope: string;
  folders?: LibraryFolderItem[];
  quizzes: LibraryQuiz[];
  renderFolder?: (item: LibraryFolderItem) => React.JSX.Element;
  renderQuiz: (quiz: LibraryQuiz) => React.JSX.Element;
  /** Shown when there is nothing to list. */
  emptyState: ReactNode;
}

export function QuizLibraryGrid({
  scope,
  folders = [],
  quizzes,
  renderFolder,
  renderQuiz,
  emptyState,
}: QuizLibraryGridProps) {
  if (folders.length === 0 && quizzes.length === 0) {
    return <ViewTransition>{emptyState}</ViewTransition>;
  }

  return (
    <LibraryScopeContext value={scope}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <ViewTransition>
          {renderFolder === undefined
            ? null
            : folders.map((item) => (
                <ViewTransition
                  key={item.id}
                  name={`folder-${scope}-${item.id}`}
                >
                  {renderFolder(item)}
                </ViewTransition>
              ))}
          {quizzes.map((quiz) => renderQuiz(quiz))}
        </ViewTransition>
      </div>
    </LibraryScopeContext>
  );
}

interface LibraryDragDropProps {
  children: ReactNode;
  onMoveQuiz: (quizId: string, folderId: string) => void;
  onMoveFolder: (folderId: string, parentId: string) => void;
}

const readString = (data: Record<string, unknown> | undefined, key: string) => {
  const value = data?.[key];
  return typeof value === "string" ? value : undefined;
};

/**
 * Quizzes and folders dragged onto a folder card or a breadcrumb move there.
 */
export function LibraryDragDrop({
  children,
  onMoveQuiz,
  onMoveFolder,
}: LibraryDragDropProps) {
  return (
    <DragDropProvider
      onDragEnd={(event) => {
        if (event.canceled) {
          return;
        }
        const source = event.operation.source?.data;
        const target = event.operation.target?.data;
        const targetFolderId = readString(target, "folderId");
        if (targetFolderId === undefined) {
          return;
        }

        const quizId = readString(source, "quizId");
        if (source?.type === "quiz" && quizId !== undefined) {
          onMoveQuiz(quizId, targetFolderId);
          return;
        }

        const folderId = readString(source, "folderId");
        if (source?.type === "folder" && folderId !== undefined) {
          onMoveFolder(folderId, targetFolderId);
        }
      }}
    >
      {children}
    </DragDropProvider>
  );
}
