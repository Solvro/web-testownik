import { afterEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-error";
import { deleteCookie, setCookie } from "@/lib/cookies";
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

it("builds the request options again for every request", async () => {
  const page = { count: 0, next: null, previous: null, results: [] };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json(page));
  vi.stubGlobal("fetch", fetchMock);
  const getOptions = vi.fn(() => ({ signal: AbortSignal.timeout(3000) }));
  const cachedService = new BlogService("http://test.local/api", getOptions);

  await cachedService.getPosts();
  await cachedService.getPosts();

  const signals = fetchMock.mock.calls.map(
    ([, options]) => (options as RequestInit).signal,
  );
  expect(signals[0]).toBeInstanceOf(AbortSignal);
  expect(signals[1]).not.toBe(signals[0]);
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
    await expect(request).rejects.toBeInstanceOf(ApiError);
    await expect(request).rejects.toMatchObject({ status });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  },
);
