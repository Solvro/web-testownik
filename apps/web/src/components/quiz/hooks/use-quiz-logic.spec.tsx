import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { AccessLevel } from "@testownik/core/quiz/types";
import type {
  QuizSession,
  QuizWithUserProgress,
} from "@testownik/core/quiz/types";
import { HttpResponse, http } from "msw";
import { Suspense } from "react";
import type { PropsWithChildren } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { AppContextProvider } from "@/app-context-provider";
import { AUTH_COOKIES } from "@/lib/auth/constants";
import { setCookie } from "@/lib/cookies";
import { server } from "@/test-utils/mocks/server";
import { generateTestToken } from "@/test-utils/token-factory";

import { useQuizLogic } from "./use-quiz-logic";

const QUIZ_LIST_KEYS = [
  ["user-quizzes"],
  ["shared-quizzes"],
  ["last-used-quizzes"],
] as const;

const makeQuiz = (quizId: string): QuizWithUserProgress => ({
  id: quizId,
  title: "Algorithms",
  description: "",
  visibility: AccessLevel.PRIVATE,
  allow_anonymous: false,
  is_anonymous: false,
  version: 1,
  questions: [
    {
      id: "q-1",
      order: 1,
      text: "Question 1",
      type: "single_choice",
      open_matching: "exact",
      answers: [
        { id: "a-1", order: 1, text: "Correct", is_correct: true },
        { id: "a-2", order: 2, text: "Wrong", is_correct: false },
      ],
    },
    {
      id: "q-2",
      order: 2,
      text: "Question 2",
      type: "single_choice",
      open_matching: "exact",
      answers: [
        { id: "a-3", order: 1, text: "Correct", is_correct: true },
        { id: "a-4", order: 2, text: "Wrong", is_correct: false },
      ],
    },
  ],
  current_session: {
    id: "session-1",
    started_at: "2026-02-01T10:00:00.000Z",
    ended_at: null,
    is_active: true,
    study_time: 0,
    current_question: "q-1",
    answers: [],
  },
});

const seedQuizLists = (queryClient: QueryClient) => {
  for (const key of QUIZ_LIST_KEYS) {
    queryClient.setQueryData(key, []);
  }
};

const areAllQuizListsInvalidated = (queryClient: QueryClient) =>
  QUIZ_LIST_KEYS.every(
    (key) => queryClient.getQueryState(key)?.isInvalidated === true,
  );

const setup = async (quizId = "quiz-1") => {
  const token = await generateTestToken({
    user_id: "user-1",
    account_type: "guest",
  });
  setCookie(AUTH_COOKIES.ACCESS_TOKEN, token);

  const resetSession: QuizSession = {
    id: "session-2",
    started_at: "2026-02-02T10:00:00.000Z",
    ended_at: null,
    is_active: true,
    study_time: 0,
    current_question: "q-1",
    answers: [],
  };

  server.use(
    http.get(`*/quizzes/${quizId}/`, () => HttpResponse.json(makeQuiz(quizId))),
    http.post(`*/quizzes/${quizId}/answer/`, () =>
      HttpResponse.json({
        id: "ans-1",
        question: "q-1",
        answered_at: "2026-02-02T10:00:00.000Z",
        selected_answers: ["a-1"],
        was_correct: true,
      }),
    ),
    http.delete(`*/quizzes/${quizId}/progress/`, () =>
      HttpResponse.json(resetSession),
    ),
  );

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: 60_000,
      },
    },
  });
  seedQuizLists(queryClient);

  const wrapper = ({ children }: PropsWithChildren) => (
    <AppContextProvider initialUser={null}>
      <QueryClientProvider client={queryClient}>
        <Suspense fallback={null}>{children}</Suspense>
      </QueryClientProvider>
    </AppContextProvider>
  );

  const hook = renderHook(() => useQuizLogic({ quizId }), { wrapper });
  await waitFor(() => {
    expect(hook.result.current.quiz.id).toBe(quizId);
  });

  return { hook, queryClient };
};

afterEach(() => {
  cleanup();
});

describe("useQuizLogic quiz list cache invalidation", () => {
  it("invalidates quiz list queries when opening a quiz", async () => {
    const { queryClient } = await setup();

    await waitFor(() => {
      expect(areAllQuizListsInvalidated(queryClient)).toBe(true);
    });
  });

  it("invalidates quiz list queries after recording an answer", async () => {
    const { hook, queryClient } = await setup();

    await waitFor(() => {
      expect(areAllQuizListsInvalidated(queryClient)).toBe(true);
    });
    seedQuizLists(queryClient);
    expect(areAllQuizListsInvalidated(queryClient)).toBe(false);

    act(() => {
      hook.result.current.actions.setSelectedAnswers(["a-1"]);
    });
    act(() => {
      hook.result.current.actions.nextAction();
    });

    await waitFor(() => {
      expect(areAllQuizListsInvalidated(queryClient)).toBe(true);
    });
  });

  it("invalidates quiz list queries after skipping a question", async () => {
    const { hook, queryClient } = await setup();

    await waitFor(() => {
      expect(areAllQuizListsInvalidated(queryClient)).toBe(true);
    });
    seedQuizLists(queryClient);
    expect(areAllQuizListsInvalidated(queryClient)).toBe(false);

    act(() => {
      hook.result.current.actions.skipQuestion();
    });

    await waitFor(() => {
      expect(areAllQuizListsInvalidated(queryClient)).toBe(true);
    });
  });

  it("invalidates quiz list queries after resetting progress", async () => {
    const { hook, queryClient } = await setup();

    await waitFor(() => {
      expect(areAllQuizListsInvalidated(queryClient)).toBe(true);
    });
    seedQuizLists(queryClient);
    expect(areAllQuizListsInvalidated(queryClient)).toBe(false);

    await act(async () => {
      await hook.result.current.actions.resetProgress();
    });

    await waitFor(() => {
      expect(areAllQuizListsInvalidated(queryClient)).toBe(true);
    });
  });
});
