import { render, screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeEach, expect, it, vi } from "vitest";

import { API_URL } from "@/lib/api";
import { server } from "@/test-utils/mocks/server";
import { Providers } from "@/test-utils/providers";
import { generateTestToken } from "@/test-utils/token-factory";

import { WrappedPageClient } from "./2025-26-l/client";
import { withSearchParameters } from "./editions";
import GlobalWrappedPage from "./global/page";
import WrappedPage from "./page";

const { redirect } = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
}));

vi.mock("next/image", () => ({ default: () => null }));
vi.mock("./2025-26-l/fonts", () => ({ wrappedFontVariables: "" }));

beforeEach(() => {
  redirect.mockClear();
});

const props = (query: Record<string, string>) => ({
  params: Promise.resolve({}),
  searchParams: Promise.resolve(query),
});

it("sends old links to the current edition and keeps the query", async () => {
  await WrappedPage(props({ utm_source: "ig" }));
  expect(redirect).toHaveBeenCalledWith("/wrapped/2025-26-l?utm_source=ig");
});

it("sends the old global link to the archived edition", async () => {
  await GlobalWrappedPage(props({}));
  expect(redirect).toHaveBeenCalledWith("/wrapped/2025-26-l/global");
});

it("keeps repeated query parameters", () => {
  expect(withSearchParameters("/a", { b: ["1", "2"], c: undefined })).toBe(
    "/a?b=1&b=2",
  );
});

it("asks the API for the archived term", async () => {
  let term: string | null = null;
  server.use(
    http.get(`${API_URL}/wrapped/`, ({ request }) => {
      term = new URL(request.url).searchParams.get("term");
      return HttpResponse.json({ is_empty: true, season: null });
    }),
  );
  render(
    <Providers accessToken={await generateTestToken()}>
      <WrappedPageClient />
    </Providers>,
  );
  expect(await screen.findByText(/nie rozwiązywałeś/i)).toBeInTheDocument();
  expect(term).toBe("2025/26-L");
});
