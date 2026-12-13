import { afterEach, expect, it, vi } from "vitest";

import { deleteCookie, setCookie } from "@/lib/cookies";
import { ApiRequestError } from "@/services/base-api.service";
import { BlogService } from "@/services/blog.service";

const service = new BlogService("http://test.local/api");

afterEach(() => {
  vi.unstubAllGlobals();
  deleteCookie("access_token");
});

it("preserves limit/offset pagination and never refreshes an expired session", async () => {
  setCookie("access_token", "expired-token");
  const page = { count: 12, next: null, previous: "previous", results: [] };
  const fetchMock = vi.fn().mockResolvedValue(Response.json(page));
  vi.stubGlobal("fetch", fetchMock);

  await expect(service.getPosts(10, 10)).resolves.toEqual(page);

  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    "http://test.local/api/blog/posts/?limit=10&offset=10",
    expect.objectContaining({
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
    }),
  );
});

it("uses the backend's recent filter with an explicit pagination limit", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(
      Response.json({ count: 0, next: null, previous: null, results: [] }),
    );
  vi.stubGlobal("fetch", fetchMock);

  await service.getRecentPosts(14);

  expect(fetchMock).toHaveBeenCalledWith(
    "http://test.local/api/blog/posts/?recent=14&limit=10&offset=0",
    expect.anything(),
  );
});

it("encodes the slug as one path segment", async () => {
  const fetchMock = vi.fn().mockResolvedValue(Response.json({ title: "News" }));
  vi.stubGlobal("fetch", fetchMock);

  await service.getPost("news/with?characters");

  expect(fetchMock).toHaveBeenCalledWith(
    "http://test.local/api/blog/posts/news%2Fwith%3Fcharacters/",
    expect.anything(),
  );
});

it("paginates posts within the selected recent period", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(
      Response.json({ count: 21, next: null, previous: null, results: [] }),
    );
  vi.stubGlobal("fetch", fetchMock);

  await service.getRecentPosts(7, 10, 10);

  expect(fetchMock).toHaveBeenCalledWith(
    "http://test.local/api/blog/posts/?recent=7&limit=10&offset=10",
    expect.anything(),
  );
});

it.each([401, 404, 500])(
  "retains HTTP %i without attempting authentication",
  async (status) => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ detail: "Unavailable" }, { status }));
    vi.stubGlobal("fetch", fetchMock);

    const request = service.getPost("missing");
    await expect(request).rejects.toBeInstanceOf(ApiRequestError);
    await expect(request).rejects.toMatchObject({ status });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  },
);
