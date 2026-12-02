import {
  configure,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  Folder,
  Library,
  QuizMetadata,
  SharedQuiz,
} from "@testownik/core/quiz/types";
import { AccessLevel } from "@testownik/core/quiz/types";
import { HttpResponse, http } from "msw";
import { useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { QuizzesPageClient } from "@/app/quizzes/client";
import { server } from "@/test-utils/mocks/server";
import { Providers } from "@/test-utils/providers";
import {
  DEFAULT_USER_PAYLOAD,
  generateTestToken,
} from "@/test-utils/token-factory";

// Next ships `ViewTransition` from its own React canary; the npm build lacks
// it. The stand-in records names mounted twice at once, which React rejects.
const viewTransitions = vi.hoisted(() => ({
  mounted: new Map<string, number>(),
  duplicates: new Set<string>(),
}));

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return {
    ...react,
    ViewTransition: ({
      children,
      name,
    }: {
      children: React.ReactNode;
      name?: string;
    }): React.ReactNode => {
      react.useEffect(() => {
        if (name === undefined) {
          return;
        }
        const count = (viewTransitions.mounted.get(name) ?? 0) + 1;
        viewTransitions.mounted.set(name, count);
        if (count > 1) {
          viewTransitions.duplicates.add(name);
        }
        return () => {
          viewTransitions.mounted.set(
            name,
            (viewTransitions.mounted.get(name) ?? 1) - 1,
          );
        };
      }, [name]);
      return children;
    },
  };
});

// The page keeps its tab and open folder in the URL, so navigation has to
// actually change what `useSearchParams` returns.
const navigation = vi.hoisted(() => {
  let search = new URLSearchParams();
  const listeners = new Set<() => void>();
  return {
    getSearch: () => search,
    navigate: (url: string) => {
      search = new URLSearchParams(url.split("?")[1] ?? "");
      for (const listener of listeners) {
        listener();
      }
    },
    reset: () => {
      search = new URLSearchParams();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: navigation.navigate,
    replace: navigation.navigate,
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  }),
  useSearchParams: () =>
    useSyncExternalStore(
      navigation.subscribe,
      navigation.getSearch,
      navigation.getSearch,
    ),
  usePathname: () => "/quizzes",
  useParams: () => ({}),
}));

const USER_ID = DEFAULT_USER_PAYLOAD.user_id;
const owner = { id: USER_ID, full_name: "Test User", photo: "" };
const created = "2026-11-01T10:00:00Z";
const createdLabel = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium",
}).format(new Date(created));

const folder = (overrides: Partial<Folder> & Pick<Folder, "id" | "name">) =>
  ({
    created_at: created,
    parent: "root",
    quizzes: [],
    subfolders: [],
    folder_type: "regular",
    ...overrides,
  }) satisfies Folder;

const folders: Folder[] = [
  folder({
    id: "root",
    name: "Moje quizy",
    parent: null,
    quizzes: ["q-algebra"],
    subfolders: ["archive", "trash", "studia", "pusty"],
  }),
  folder({
    id: "archive",
    name: "Archiwum",
    folder_type: "archive",
    quizzes: ["q-old"],
  }),
  folder({
    id: "trash",
    name: "Kosz",
    folder_type: "trash",
    quizzes: ["q-deleted"],
  }),
  folder({ id: "studia", name: "Studia", quizzes: ["q-physics"] }),
  folder({ id: "pusty", name: "Pusty folder" }),
];

const metadata = (id: string, title: string): QuizMetadata => ({
  id,
  title,
  description: "",
  visibility: AccessLevel.PRIVATE,
  allow_anonymous: false,
  is_anonymous: false,
  version: 1,
  can_edit: true,
  created_at: created,
  updated_at: created,
  last_used_at: null,
});

const quizItem = (
  id: string,
  name: string,
  dates: { archived_at?: string; deleted_at?: string } = {},
) => ({
  id,
  name,
  description: "",
  type: "quiz" as const,
  owner,
  can_edit: true,
  created_at: created,
  archived_at: dates.archived_at ?? null,
  deleted_at: dates.deleted_at ?? null,
});

const folderItem = (id: string, name: string) => ({
  id,
  name,
  type: "folder" as const,
  owner,
  can_edit: true,
  created_at: created,
});

const libraries: Record<string, Library> = {
  root: {
    path: [{ id: "root", name: "Moje quizy" }],
    items: [
      folderItem("archive", "Archiwum"),
      folderItem("trash", "Kosz"),
      folderItem("studia", "Studia"),
      folderItem("pusty", "Pusty folder"),
      quizItem("q-algebra", "Algebra"),
    ],
  },
  studia: {
    path: [
      { id: "root", name: "Moje quizy" },
      { id: "studia", name: "Studia" },
    ],
    items: [quizItem("q-physics", "Fizyka")],
  },
  pusty: {
    path: [
      { id: "root", name: "Moje quizy" },
      { id: "pusty", name: "Pusty folder" },
    ],
    items: [],
  },
  archive: {
    path: [
      { id: "root", name: "Moje quizy" },
      { id: "archive", name: "Archiwum" },
    ],
    items: [quizItem("q-old", "Stary quiz", { archived_at: created })],
  },
  trash: {
    path: [
      { id: "root", name: "Moje quizy" },
      { id: "trash", name: "Kosz" },
    ],
    items: [quizItem("q-deleted", "Usunięty quiz", { deleted_at: created })],
  },
};

const sharedQuiz: SharedQuiz = {
  id: "share-1",
  quiz: {
    ...metadata("q-shared", "Quiz od kolegi"),
    creator: { id: "someone-else", full_name: "Kolega", photo: "" },
    can_edit: false,
  },
  access_level: AccessLevel.SHARED,
  user: null,
  group: null,
  allow_edit: false,
};

const requests: string[] = [];

beforeEach(() => {
  navigation.reset();
  viewTransitions.mounted.clear();
  viewTransitions.duplicates.clear();
  requests.length = 0;
  server.use(
    http.get("*/quizzes/", () =>
      HttpResponse.json([
        metadata("q-algebra", "Algebra"),
        metadata("q-physics", "Fizyka"),
        {
          ...metadata("q-public", "Publiczny quiz"),
          visibility: AccessLevel.PUBLIC,
        },
      ]),
    ),
    http.get("*/folders/", () => HttpResponse.json(folders)),
    http.get("*/library/", () => HttpResponse.json(libraries.root)),
    http.get("*/library/:folderId/", ({ params }) =>
      HttpResponse.json(libraries[params.folderId as string]),
    ),
    http.get("*/shared-quizzes/", () => HttpResponse.json([sharedQuiz])),
    http.get("*/last-used-quizzes/", () =>
      HttpResponse.json({ count: 0, next: null, previous: null, results: [] }),
    ),
    http.post("*/quizzes/:id/restore/", ({ params }) => {
      requests.push(`restore ${params.id as string}`);
      return HttpResponse.json({ status: "Quiz restored successfully" });
    }),
    http.delete("*/folders/:id/", ({ params }) => {
      requests.push(`delete-folder ${params.id as string}`);
      return new HttpResponse(null, { status: 204 });
    }),
  );
});

const setup = async () => {
  const user = userEvent.setup();
  const token = await generateTestToken();
  render(
    <Providers accessToken={token}>
      <QuizzesPageClient userId={USER_ID} />
    </Providers>,
  );
  return { user };
};

const openTab = async (
  user: ReturnType<typeof userEvent.setup>,
  name: RegExp,
) => {
  await user.click(screen.getByRole("tab", { name }));
};

// Each test goes through several requests and tab switches; the default 1 s
// for `findBy*` runs out on a loaded machine.
configure({ asyncUtilTimeout: 5000 });

describe("QuizzesPage", { timeout: 20_000 }, () => {
  it("starts on Wszystkie with the root folder and archived quizzes", async () => {
    await setup();

    expect(screen.getByRole("tab", { name: /wszystkie/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await screen.findByText("Algebra")).toBeInTheDocument();
    expect(screen.getByText("Studia")).toBeInTheDocument();
    expect(screen.getByText("Prywatne")).toBeInTheDocument();
    expect(await screen.findByText("Stary quiz")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /folder Archiwum/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /folder Kosz/ })).toBeNull();
  });

  it("opens every tab", async () => {
    const { user } = await setup();
    await screen.findByText("Algebra");

    await openTab(user, /moja biblioteka/i);
    expect(await screen.findByText("Algebra")).toBeInTheDocument();
    expect(screen.queryByText("Stary quiz")).toBeNull();

    await openTab(user, /publiczne/i);
    expect(await screen.findByText("Publiczny quiz")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText("Algebra")).toBeNull();
    });

    await openTab(user, /udostępnione dla mnie/i);
    expect(await screen.findByText("Quiz od kolegi")).toBeInTheDocument();

    await openTab(user, /archiwum/i);
    const archived = await screen.findByRole("link", {
      name: /quiz Stary quiz/,
    });
    expect(within(archived).getByText(createdLabel)).toBeInTheDocument();

    await openTab(user, /ostatnio usunięte/i);
    const deletedTitle = await screen.findByText("Usunięty quiz");
    const deleted = deletedTitle.closest("[data-slot=card]");
    expect(
      within(deleted as HTMLElement).getByText(createdLabel),
    ).toBeInTheDocument();

    await openTab(user, /wszystkie/i);
    expect(await screen.findByText("Algebra")).toBeInTheDocument();

    await openTab(user, /moja biblioteka/i);
    await openTab(user, /wszystkie/i);
    await openTab(user, /archiwum/i);
    await openTab(user, /wszystkie/i);
    expect(await screen.findByText("Algebra")).toBeInTheDocument();
    expect([...viewTransitions.duplicates]).toEqual([]);
  });

  it("opens a folder and goes back through the breadcrumb", async () => {
    const { user } = await setup();

    await user.click(
      await screen.findByRole("link", { name: /folder Studia/ }),
    );
    expect(await screen.findByText("Fizyka")).toBeInTheDocument();
    expect(screen.queryByText("Algebra")).toBeNull();

    const breadcrumb = screen.getByRole("navigation", { name: /breadcrumb/i });
    await user.click(
      within(breadcrumb).getByRole("button", { name: "Wszystkie" }),
    );
    expect(await screen.findByText("Algebra")).toBeInTheDocument();
  });

  it("searches the whole tab, not only the open folder", async () => {
    navigation.navigate("/quizzes?folderId=studia");
    const { user } = await setup();
    expect(await screen.findByText("Fizyka")).toBeInTheDocument();

    const search = screen.getByPlaceholderText("Wyszukaj quiz");
    await user.type(search, "algeb");
    expect(await screen.findByText("Algebra")).toBeInTheDocument();
    expect(screen.queryByText("Fizyka")).toBeNull();
    expect(
      screen.getByText(/Wyniki wyszukiwania w zakładce „Wszystkie”/),
    ).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "stary");
    expect(await screen.findByText("Stary quiz")).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "pusty");
    await user.click(
      await screen.findByRole("link", { name: /folder Pusty folder/ }),
    );
    expect(search).toHaveValue("");
    expect(navigation.getSearch().get("folderId")).toBe("pusty");
  });

  it("shows an empty folder", async () => {
    navigation.navigate("/quizzes?folderId=pusty");
    await setup();

    expect(
      await screen.findByText("Ten folder jest pusty"),
    ).toBeInTheDocument();
  });

  it("restores a quiz from the trash", async () => {
    const { user } = await setup();
    // Let the page settle first; switching tabs mid-load is flaky on CI.
    await screen.findByText("Algebra");
    await openTab(user, /ostatnio usunięte/i);
    await waitFor(() => {
      expect(
        screen.getByRole("tab", { name: /ostatnio usunięte/i }),
      ).toHaveAttribute("aria-selected", "true");
    });
    const title = await within(screen.getByRole("tabpanel")).findByText(
      "Usunięty quiz",
    );
    const card = title.closest("[data-slot=card]");
    expect(card).not.toBeNull();

    await user.click(
      within(card as HTMLElement).getByRole("button", { name: "Więcej opcji" }),
    );
    await user.click(await screen.findByRole("menuitem", { name: "Przywróć" }));

    await waitFor(() => {
      expect(requests).toContain("restore q-deleted");
    });
  });

  it("does not ask the API to delete a folder that still holds quizzes", async () => {
    const { user } = await setup();
    const title = await screen.findByText("Studia");
    const card = title.closest("[data-slot=card]");

    await user.click(
      within(card as HTMLElement).getByRole("button", { name: "Więcej opcji" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Usuń Folder" }),
    );
    await user.click(await screen.findByRole("button", { name: "Usuń" }));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(requests).not.toContain("delete-folder studia");
  });
});
