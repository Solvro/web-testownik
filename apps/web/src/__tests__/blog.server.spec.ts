import { afterEach, expect, it, vi } from "vitest";

import { getNewsSlugs } from "@/lib/blog.server";

vi.mock("server-only", () => ({}));

function page(count: number, slugs: string[]) {
  return Response.json({ count, results: slugs.map((slug) => ({ slug })) });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("reads every page of posts with cached requests", async () => {
  const firstPage = Array.from(
    { length: 100 },
    (_, index) => `post-${String(index)}`,
  );
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(page(101, firstPage))
    .mockResolvedValueOnce(page(101, ["last"]));
  vi.stubGlobal("fetch", fetchMock);

  await expect(getNewsSlugs()).resolves.toEqual([...firstPage, "last"]);

  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock).toHaveBeenLastCalledWith(
    expect.stringContaining("limit=100&offset=100"),
    expect.objectContaining({ next: { revalidate: 600 } }),
  );
});

it("returns what it has when the backend fails", async () => {
  vi.spyOn(console, "error").mockImplementation(vi.fn());
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

  await expect(getNewsSlugs()).resolves.toEqual([]);
});
