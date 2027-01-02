import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  AnswerRecord,
  Question,
  QuizWithUserProgress,
} from "@testownik/core/quiz/types";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FlashcardsPageClient } from "@/app/quiz/[quizId]/flashcards/client";
import { quizDetailQueryKey } from "@/components/quiz/helpers/utils";

interface ContinuityOptions {
  onAnswerChecked: (next: Question | null, record?: AnswerRecord) => void;
}

const { recordAnswer, continuity } = vi.hoisted(() => ({
  recordAnswer: vi.fn(),
  continuity: { options: null as ContinuityOptions | null },
}));
vi.mock("@/services", () => ({
  getQuizService: () => ({ recordAnswer }),
}));
vi.mock("@/components/quiz/hooks/use-quiz-continuity", () => ({
  useQuizContinuity: (options: ContinuityOptions) => {
    continuity.options = options;
    return {
      isDisconnected: false,
      isHost: true,
      peerConnections: [],
      sendAnswerChecked: vi.fn(),
      sendQuestionUpdate: vi.fn(),
      sendResetProgress: vi.fn(),
      disconnect: vi.fn(),
      reconnect: vi.fn(),
    };
  },
}));
vi.mock("@/components/ai/ai-explain-card", () => ({
  AiExplanationCard: () => null,
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

function question(number: number, fields: Partial<Question> = {}): Question {
  return {
    id: `q${String(number)}`,
    order: number,
    text: `Pytanie ${String(number)}`,
    type: "open",
    open_matching: "exact",
    answers: [
      {
        id: `a${String(number)}`,
        order: 1,
        text: `Odpowiedź ${String(number)}`,
        is_correct: true,
      },
    ],
    ...fields,
  };
}

function setup(fields: Partial<QuizWithUserProgress> = {}) {
  const client = new QueryClient();
  client.setQueryData(quizDetailQueryKey("q"), {
    id: "q",
    title: "Quiz",
    description: "",
    creator: null,
    questions: [question(1), question(2), question(3)],
    user_settings: { initial_reoccurrences: 1, wrong_answer_reoccurrences: 1 },
    current_session: {
      id: "s",
      started_at: "2026-01-01T00:00:00Z",
      ended_at: null,
      is_active: true,
      study_time: 0,
      current_question: "q1",
      answers: [],
    },
    ...fields,
  });
  render(
    <QueryClientProvider client={client}>
      <FlashcardsPageClient quizId="q" />
    </QueryClientProvider>,
  );
}

const card = () => screen.getByRole("group", { name: /^Fiszka/ });
const grade = (name: RegExp) => screen.getByRole("button", { name });

describe("FlashcardsPageClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recordAnswer.mockResolvedValue({});
  });

  it("flips from a button and announces the answer", async () => {
    setup();
    await userEvent.click(grade(/Pokaż odpowiedź/));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Odpowiedź: Odpowiedź 1",
    );
    expect(card()).toHaveAccessibleName("Fiszka: pytanie 1, odpowiedź");
    await userEvent.click(grade(/Pokaż pytanie/));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("records a grade once and hands the focus to the next card", async () => {
    setup();
    await userEvent.click(grade(/^Umiem/));
    await waitFor(() => {
      expect(card()).not.toHaveAccessibleName(/pytanie 1,/);
    });
    expect(recordAnswer).toHaveBeenCalledOnce();
    expect(recordAnswer.mock.calls[0][4]).toEqual({ selfAssessment: true });
    expect(card()).toHaveFocus();
  });

  it("moves on to a visible card after a peer's check", async () => {
    setup();
    act(() => {
      continuity.options?.onAnswerChecked(question(2), {
        id: "peer",
        question: "q1",
        answered_at: "2026-01-01T00:00:00Z",
        selected_answers: [],
        was_correct: true,
      });
    });
    await userEvent.click(grade(/^Umiem/));
    await waitFor(() => {
      expect(card()).toHaveAccessibleName("Fiszka: pytanie 2, pytanie");
    });
    // The peer's record stands; this grade only moved on.
    expect(recordAnswer).not.toHaveBeenCalled();
    expect(grade(/^Umiem/)).toBeEnabled();
    expect(screen.getByTestId("flashcard").firstElementChild).not.toHaveStyle({
      opacity: "0",
    });
  });

  it("gives a question repeated after a peer's check a fresh card", async () => {
    setup({ questions: [question(1)] });
    act(() => {
      continuity.options?.onAnswerChecked(question(1), {
        id: "peer",
        question: "q1",
        answered_at: "2026-01-01T00:00:00Z",
        selected_answers: [],
        was_correct: false,
      });
    });
    const answered = screen.getByTestId("flashcard");
    await userEvent.click(grade(/^Umiem/));
    await waitFor(() => {
      expect(screen.getByTestId("flashcard")).not.toBe(answered);
    });
    expect(grade(/^Umiem/)).toBeEnabled();
  });

  it("leaves Alt with an arrow to the browser", () => {
    setup();
    const notPrevented = fireEvent.keyDown(document.body, {
      key: "ArrowLeft",
      altKey: true,
    });
    expect(notPrevented).toBe(true);
    expect(grade(/^Nie umiem/)).toBeEnabled();
  });

  it("blocks external images until they are approved", async () => {
    setup({
      creator: { id: "somebody", full_name: "Ktoś", photo: "" },
      has_external_images: true,
      questions: [
        question(1, { image: "https://images.example/a.png" }),
        question(2),
      ],
    });
    expect(screen.queryByAltText("Pytanie 1")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Załaduj zdjęcia" }),
    );
    expect(screen.getByAltText("Pytanie 1")).toBeInTheDocument();
  });

  it("says when an answer could not be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      // Expected here.
    });
    recordAnswer.mockRejectedValue(new Error("offline"));
    setup();
    await userEvent.click(grade(/^Umiem/));
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "Nie udało się zapisać odpowiedzi.",
        expect.objectContaining({ id: "answer-not-saved" }),
      );
    });
  });
});
