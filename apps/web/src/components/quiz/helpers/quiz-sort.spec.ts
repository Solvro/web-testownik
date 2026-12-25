import { AccessLevel } from "@testownik/core/quiz/types";
import type { QuizMetadata, SharedQuiz } from "@testownik/core/quiz/types";
import { describe, expect, it } from "vitest";

import { quizSortComparators } from "./quiz-sort";

const makeQuizMetadata = (
  overrides: Partial<QuizMetadata> & Pick<QuizMetadata, "id" | "title">,
): QuizMetadata => ({
  description: "",
  visibility: AccessLevel.PRIVATE,
  allow_anonymous: false,
  is_anonymous: false,
  version: 1,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  last_used_at: null,
  ...overrides,
});

const makeSharedQuiz = (
  overrides: Partial<QuizMetadata> & Pick<QuizMetadata, "id" | "title">,
): SharedQuiz => ({
  id: `shared-${overrides.id}`,
  quiz: makeQuizMetadata(overrides),
  access_level: AccessLevel.SHARED,
  user: null,
  group: null,
  allow_edit: false,
});

describe("quizSortComparators.lastUsed", () => {
  it("sorts quizzes from most recently used to least, placing unused quizzes last", () => {
    const quizzes = [
      makeQuizMetadata({
        id: "unused-old",
        title: "Unused Old",
        created_at: "2026-01-01T10:00:00.000Z",
        last_used_at: null,
      }),
      makeQuizMetadata({
        id: "used-older",
        title: "Used Older",
        created_at: "2026-01-05T10:00:00.000Z",
        last_used_at: "2026-02-01T10:00:00.000Z",
      }),
      makeQuizMetadata({
        id: "unused-new",
        title: "Unused New",
        created_at: "2026-02-10T10:00:00.000Z",
        last_used_at: null,
      }),
      makeQuizMetadata({
        id: "used-newest",
        title: "Used Newest",
        created_at: "2026-01-02T10:00:00.000Z",
        last_used_at: "2026-02-15T10:00:00.000Z",
      }),
    ];

    expect(
      quizzes.toSorted(quizSortComparators.lastUsed).map((q) => q.id),
    ).toEqual(["used-newest", "used-older", "unused-new", "unused-old"]);
  });

  it("handles shared quizzes deterministically when last_used_at is null or invalid", () => {
    const shared = [
      makeSharedQuiz({
        id: "s-invalid",
        title: "B Quiz",
        created_at: "2026-01-01T00:00:00.000Z",
        last_used_at: "not-a-date",
      }),
      makeSharedQuiz({
        id: "s-tie-a",
        title: "A Quiz",
        created_at: "2026-01-01T00:00:00.000Z",
        last_used_at: null,
      }),
      makeSharedQuiz({
        id: "s-used",
        title: "Used Shared",
        created_at: "2025-12-01T00:00:00.000Z",
        last_used_at: "2026-02-05T12:00:00.000Z",
      }),
      makeSharedQuiz({
        id: "s-newer",
        title: "Newer Unused",
        created_at: "2026-02-01T00:00:00.000Z",
        last_used_at: null,
      }),
    ];

    expect(
      shared.toSorted(quizSortComparators.lastUsed).map((sq) => sq.quiz.id),
    ).toEqual(["s-used", "s-newer", "s-tie-a", "s-invalid"]);
  });
});
