import type { QuizMetadata, SharedQuiz } from "@testownik/core/quiz/types";

export type SortableQuiz = QuizMetadata | SharedQuiz;
export type QuizComparator = (a: SortableQuiz, b: SortableQuiz) => number;

export function getQuizTitle(quiz: SortableQuiz): string {
  return "quiz" in quiz ? quiz.quiz.title : quiz.title;
}

function getTimestamp(dateString: string | null | undefined): number {
  if (dateString == null) {
    return 0;
  }
  const time = new Date(dateString).getTime();
  return Number.isNaN(time) ? 0 : time;
}

export function getQuizCreationTimestamp(quiz: SortableQuiz): number {
  const dateString = "quiz" in quiz ? quiz.quiz.created_at : quiz.created_at;
  return getTimestamp(dateString);
}

export function getQuizLastUsedTimestamp(quiz: SortableQuiz): number {
  const dateString =
    "quiz" in quiz ? quiz.quiz.last_used_at : quiz.last_used_at;
  return getTimestamp(dateString);
}

export const quizSortComparators = {
  ascending: (a: SortableQuiz, b: SortableQuiz): number =>
    getQuizTitle(a).localeCompare(getQuizTitle(b)),
  descending: (a: SortableQuiz, b: SortableQuiz): number =>
    getQuizTitle(b).localeCompare(getQuizTitle(a)),
  latest: (a: SortableQuiz, b: SortableQuiz): number =>
    getQuizCreationTimestamp(b) - getQuizCreationTimestamp(a),
  oldest: (a: SortableQuiz, b: SortableQuiz): number =>
    getQuizCreationTimestamp(a) - getQuizCreationTimestamp(b),
  lastUsed: (a: SortableQuiz, b: SortableQuiz): number => {
    const lastUsedDiff =
      getQuizLastUsedTimestamp(b) - getQuizLastUsedTimestamp(a);
    if (lastUsedDiff !== 0) {
      return lastUsedDiff;
    }
    const createdDiff =
      getQuizCreationTimestamp(b) - getQuizCreationTimestamp(a);
    if (createdDiff !== 0) {
      return createdDiff;
    }
    return getQuizTitle(a).localeCompare(getQuizTitle(b));
  },
} satisfies Record<string, QuizComparator>;
