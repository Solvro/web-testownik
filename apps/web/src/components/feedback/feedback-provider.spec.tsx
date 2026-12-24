import type { FeedbackProviderProps } from "@solvro/feedback/react";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { JWTPayload } from "@/lib/auth/types";
import { DEFAULT_USER_PAYLOAD } from "@/test-utils/token-factory";

const navigation = vi.hoisted(
  (): { pathname: string; parameters: Record<string, string> } => ({
    pathname: "/quizzes",
    parameters: {},
  }),
);

const widget = vi.hoisted(() => ({
  loaded: vi.fn(),
  shouldFail: false,
  props: [] as FeedbackProviderProps[],
  open: vi.fn(),
  close: vi.fn(),
  clear: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => navigation.pathname,
  useParams: () => navigation.parameters,
}));

/** Loads the app's modules again, because the settings are read on import. */
async function setup({
  user = DEFAULT_USER_PAYLOAD,
  isSessionLoading = false,
}: { user?: JWTPayload | null; isSessionLoading?: boolean } = {}) {
  vi.resetModules();
  vi.doMock("@solvro/feedback/react", () => {
    widget.loaded();
    if (widget.shouldFail) {
      throw new Error("The chunk is gone");
    }
    return {
      FeedbackProvider: (props: FeedbackProviderProps) => {
        widget.props.push(props);
        return <div>{props.children}</div>;
      },
      useFeedback: () => widget,
    };
  });

  const { QueryClient, QueryClientProvider } =
    await import("@tanstack/react-query");
  const { AppContext } = await import("@/app-context");
  const { AppFeedbackProvider } = await import("./feedback-provider");
  const { NavLinks } = await import("@/components/navbar/nav-links");
  const { LogoutButton } = await import("@/components/navbar/logout-button");
  const { ReportProblemLink } = await import("./report-problem-link");

  render(
    <AppContext.Provider
      value={{
        isAuthenticated: user !== null,
        isSessionLoading,
        user,
        checkPermission: () => false,
      }}
    >
      <QueryClientProvider client={new QueryClient()}>
        <AppFeedbackProvider release="abc123">
          <NavLinks variant="mobile" />
          <LogoutButton />
          <ReportProblemLink />
        </AppFeedbackProvider>
      </QueryClientProvider>
    </AppContext.Provider>,
  );
  return userEvent.setup();
}

function turnOn() {
  vi.stubEnv("NEXT_PUBLIC_FEEDBACK_URL", "https://feedback.example.com");
  vi.stubEnv("NEXT_PUBLIC_FEEDBACK_APP", "public-key");
}

async function clickMenuItem(user: Awaited<ReturnType<typeof setup>>) {
  await user.click(screen.getByRole("button", { name: "Prześlij opinię" }));
}

beforeEach(() => {
  navigation.pathname = "/quizzes";
  navigation.parameters = {};
  widget.shouldFail = false;
  widget.props = [];
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.doUnmock("@solvro/feedback/react");
});

describe("without the service's address and key", () => {
  it.each([
    ["neither", undefined, undefined],
    ["empty values", "", ""],
    ["only the address", "https://feedback.example.com", undefined],
    ["only the key", undefined, "public-key"],
  ])("keeps the old form and loads nothing: %s", async (_, url, app) => {
    vi.stubEnv("NEXT_PUBLIC_FEEDBACK_URL", url);
    vi.stubEnv("NEXT_PUBLIC_FEEDBACK_APP", app);
    const user = await setup();

    expect(screen.getByRole("link", { name: "GitHubie" })).toBeVisible();
    await clickMenuItem(user);

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Zgłoszenie błędu lub sugestia"),
    ).toBeInTheDocument();
    expect(widget.loaded).not.toHaveBeenCalled();
  });
});

describe("with the service's address and key", () => {
  beforeEach(turnOn);

  it("opens the widget from the menu and from the error pages", async () => {
    const user = await setup();
    await waitFor(() => {
      expect(widget.props).not.toHaveLength(0);
    });

    await clickMenuItem(user);
    expect(widget.open).toHaveBeenCalledTimes(1);
    await user.click(
      screen.getByRole("button", { name: "wysłać nam zgłoszenie" }),
    );
    expect(widget.open).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("passes the template of the page, never its address", async () => {
    navigation.pathname = "/quiz/7f1c/stats";
    navigation.parameters = { quizId: "7f1c" };
    await setup();

    await waitFor(() => {
      expect(widget.props.at(-1)).toMatchObject({
        service: "https://feedback.example.com",
        app: "public-key",
        release: "abc123",
        language: "pl",
        route: "/quiz/[quizId]/stats",
        button: {},
        person: { id: DEFAULT_USER_PAYLOAD.user_id },
      });
    });
    expect(document.documentElement).toHaveAttribute("data-feedback-button");
  });

  it("has no button over the quiz", async () => {
    navigation.pathname = "/quiz/7f1c";
    navigation.parameters = { quizId: "7f1c" };
    await setup();

    await waitFor(() => {
      expect(widget.props.at(-1)?.button).toBe(false);
    });
    expect(document.documentElement).not.toHaveAttribute(
      "data-feedback-button",
    );
  });

  it("has no button while a survey is open", async () => {
    await setup();
    await waitFor(() => {
      expect(widget.props.at(-1)?.button).toEqual({});
    });

    const surveys = document.createElement("div");
    surveys.id = "formbricks-modal-container";
    document.body.append(surveys);
    await act(async () => {
      surveys.append(document.createElement("div"));
      await Promise.resolve();
    });
    expect(widget.props.at(-1)?.button).toBe(false);

    await act(async () => {
      surveys.remove();
      await Promise.resolve();
    });
    expect(widget.props.at(-1)?.button).toEqual({});
  });

  it("does not take a loading session for a guest", async () => {
    await setup({ user: null, isSessionLoading: true });
    await waitFor(() => {
      expect(widget.props).not.toHaveLength(0);
    });
    expect(widget.props.at(-1)?.person).toBeUndefined();
  });

  it("clears the draft on sign-out", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response()));
    const user = await setup();
    await waitFor(() => {
      expect(widget.props).not.toHaveLength(0);
    });

    await user.click(screen.getByRole("button", { name: "Wyloguj się" }));
    expect(widget.clear).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it("loads nothing on the landing", async () => {
    navigation.pathname = "/";
    await setup();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(widget.loaded).not.toHaveBeenCalled();
  });

  it("goes back to the old form when the widget cannot load", async () => {
    widget.shouldFail = true;
    const user = await setup();

    await screen.findByRole("link", { name: "GitHubie" });
    await clickMenuItem(user);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});
