import { afterEach, expect, it, vi } from "vitest";

import { POST } from "./route";

vi.mock("@/env", () => ({ env: { JWT_COOKIE_DOMAIN: "test.local" } }));
vi.mock("@/lib/api", () => ({ API_URL: "https://api.test.local" }));
vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({ get: () => ({ value: "refresh" }) }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

it("passes through ban details and expires both cookies for the configured domain", async () => {
  const body = {
    type: "client_error",
    errors: [{ code: "user_banned", detail: "spam", attr: null }],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json(body, { status: 401 })),
  );
  const response = await POST();
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual(body);
  for (const name of ["refresh_token", "access_token"]) {
    expect(response.cookies.get(name)).toMatchObject({
      value: "",
      domain: "test.local",
      expires: new Date(0),
    });
  }
});

it.each([429, 503])(
  "keeps the session during a %i response",
  async (status) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status })),
    );
    const response = await POST();
    expect(response.status).toBe(status);
    expect(response.headers.has("set-cookie")).toBe(false);
  },
);
