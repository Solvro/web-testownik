import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AccessLevel } from "@testownik/core/quiz/types";
import type { QuizMetadata, SharedQuiz } from "@testownik/core/quiz/types";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { QuizzesPageClient } from "@/app/quizzes/client";
import { TooltipProvider } from "@/components/ui/tooltip";
import { server } from "@/test-utils/mocks/server";
import { Providers } from "@/test-utils/providers";
import { generateTestToken } from "@/test-utils/token-factory";

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    ViewTransition: ({ children }: { children: ReactNode }): ReactNode =>
      children,
  };
});

afterEach(() => {
  cleanup();
});

const makeQuiz = (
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

const getRenderedQuizTitles = () =>
  screen.getAllByRole("button", { name: /otwórz/i }).map((link) => {
    const card = link.closest("[data-slot='card']");
    return card?.querySelector("[data-slot='card-title']")?.textContent ?? "";
  });

describe("QuizzesPageClient", () => {
  it("sorts user and shared quizzes by most recently used on initial render", async () => {
    const userQuizzes: QuizMetadata[] = [
      makeQuiz({
        id: "u-unused",
        title: "User Unused",
        created_at: "2026-02-20T10:00:00.000Z",
        last_used_at: null,
      }),
      makeQuiz({
        id: "u-older",
        title: "User Older",
        created_at: "2026-02-19T10:00:00.000Z",
        last_used_at: "2026-02-01T10:00:00.000Z",
      }),
      makeQuiz({
        id: "u-newest",
        title: "User Newest",
        created_at: "2026-01-01T10:00:00.000Z",
        last_used_at: "2026-02-25T10:00:00.000Z",
      }),
    ];

    const sharedQuizzes: SharedQuiz[] = [
      {
        id: "sq-1",
        quiz: makeQuiz({
          id: "s-unused",
          title: "Shared Unused",
          creator: {
            id: "other-user",
            full_name: "Other User",
            photo: "",
          },
          created_at: "2026-02-10T10:00:00.000Z",
          last_used_at: null,
        }),
        access_level: AccessLevel.SHARED,
        user: null,
        group: null,
        allow_edit: false,
      },
      {
        id: "sq-2",
        quiz: makeQuiz({
          id: "s-newest",
          title: "Shared Newest",
          creator: {
            id: "other-user",
            full_name: "Other User",
            photo: "",
          },
          created_at: "2026-01-05T10:00:00.000Z",
          last_used_at: "2026-02-26T10:00:00.000Z",
        }),
        access_level: AccessLevel.SHARED,
        user: null,
        group: null,
        allow_edit: false,
      },
    ];

    server.use(
      http.get("*/quizzes/", () => HttpResponse.json(userQuizzes)),
      http.get("*/shared-quizzes/", () => HttpResponse.json(sharedQuizzes)),
    );

    const token = await generateTestToken({
      user_id: "user-1",
      account_type: "student",
    });

    render(
      <Providers accessToken={token}>
        <TooltipProvider>
          <QuizzesPageClient userId="user-1" />
        </TooltipProvider>
      </Providers>,
    );

    await screen.findByText("User Newest");

    expect(getRenderedQuizTitles()).toEqual([
      "User Newest",
      "User Older",
      "User Unused",
      "Shared Newest",
      "Shared Unused",
    ]);
  });

  it("restores last-used sorting when clearing filters", async () => {
    const user = userEvent.setup();
    const userQuizzes: QuizMetadata[] = [
      makeQuiz({
        id: "u-alpha",
        title: "Alpha",
        created_at: "2026-02-20T10:00:00.000Z",
        last_used_at: "2026-02-01T10:00:00.000Z",
      }),
      makeQuiz({
        id: "u-zeta",
        title: "Zeta",
        created_at: "2026-01-01T10:00:00.000Z",
        last_used_at: "2026-02-25T10:00:00.000Z",
      }),
    ];

    server.use(
      http.get("*/quizzes/", () => HttpResponse.json(userQuizzes)),
      http.get("*/shared-quizzes/", () => HttpResponse.json([])),
    );

    const token = await generateTestToken({
      user_id: "user-1",
      account_type: "student",
    });

    render(
      <Providers accessToken={token}>
        <TooltipProvider>
          <QuizzesPageClient userId="user-1" />
        </TooltipProvider>
      </Providers>,
    );

    await screen.findByText("Zeta");
    expect(getRenderedQuizTitles()).toEqual(["Zeta", "Alpha"]);

    await user.click(screen.getByRole("button", { name: /sortuj quizy/i }));
    await user.click(await screen.findByText("A → Z"));

    await waitFor(() => {
      expect(getRenderedQuizTitles()).toEqual(["Alpha", "Zeta"]);
    });

    await user.click(screen.getByRole("button", { name: /wyczyść filtry/i }));

    await waitFor(() => {
      expect(getRenderedQuizTitles()).toEqual(["Zeta", "Alpha"]);
    });
  });

  it("escapes special regex characters when filtering quizzes by title", async () => {
    const user = userEvent.setup();
    const userQuizzes: QuizMetadata[] = [
      makeQuiz({
        id: "u-parens",
        title: "Algorithms (2026)",
        last_used_at: "2026-02-25T10:00:00.000Z",
      }),
      makeQuiz({
        id: "u-plain",
        title: "Databases",
        last_used_at: "2026-02-20T10:00:00.000Z",
      }),
    ];

    server.use(
      http.get("*/quizzes/", () => HttpResponse.json(userQuizzes)),
      http.get("*/shared-quizzes/", () => HttpResponse.json([])),
    );

    const token = await generateTestToken({
      user_id: "user-1",
      account_type: "student",
    });

    render(
      <Providers accessToken={token}>
        <TooltipProvider>
          <QuizzesPageClient userId="user-1" />
        </TooltipProvider>
      </Providers>,
    );

    await screen.findByText("Algorithms (2026)");

    await user.type(screen.getByPlaceholderText("Wyszukaj quiz"), "(");

    await waitFor(() => {
      expect(getRenderedQuizTitles()).toEqual(["Algorithms (2026)"]);
    });
  });
});
