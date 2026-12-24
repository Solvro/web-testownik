import { afterEach, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-error";

import { UserService } from "./user.service";
import { WrappedService } from "./wrapped.service";

const api = "https://backend.test/api";
const users = new UserService(api);

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  [400, "validation_error", "required", "first_name"],
  [401, "client_error", "token_not_valid", null],
  [403, "client_error", "permission_denied", null],
  [404, "client_error", "not_found", null],
  [429, "client_error", "throttled", null],
] as const)(
  "keeps status %i, type, code and field path through the request layer",
  async (status, type, code, attribute) => {
    const errors = [{ code, detail: "Try again", attr: attribute }];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ type, errors }, { status }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const request =
      status === 404
        ? new WrappedService(api).getWrapped("2025/26-L")
        : users.getUserData();
    await expect(request).rejects.toBeInstanceOf(ApiError);
    await expect(request).rejects.toMatchObject({
      status,
      type,
      code,
      errors,
      message: attribute === null ? "Try again" : "first_name: Try again",
    });
    expect(fetchMock).toHaveBeenCalledTimes(status === 401 ? 2 : 1);
  },
);

it("retains all validation errors without printing the JSON body", async () => {
  const errors = [
    { code: "required", attr: "questions.0.text", detail: "Required" },
    { code: "invalid", attr: "non_field_errors", detail: "Check answers" },
  ];
  const error = await ApiError.fromResponse(
    Response.json({ type: "validation_error", errors }, { status: 400 }),
  );
  expect(error.errors).toEqual(errors);
  expect(error.message).toBe("questions.0.text: Required Check answers");
});

it("encodes the ban reason in the redirect", async () => {
  const error = await ApiError.fromResponse(
    Response.json(
      {
        type: "client_error",
        errors: [{ code: "user_banned", detail: "A & B", attr: null }],
      },
      { status: 403 },
    ),
  );
  expect(error.banRedirect).toBe("/?error=user_banned&ban_reason=A+%26+B");
});

it("never displays HTML or bodies outside the error envelope", async () => {
  for (const response of [
    new Response("<html>private</html>", { status: 502 }),
    Response.json({ detail: "private" }, { status: 400 }),
    Response.json(
      { type: "server_error", errors: [{ detail: "private" }] },
      { status: 500 },
    ),
  ]) {
    const error = await ApiError.fromResponse(response);
    expect(error.message).not.toContain("private");
    expect(error.message).toContain(response.status.toString());
  }
});

it("lists, reads and deletes chat history", async () => {
  const chat = { id: "chat-id", title: "Example", quiz: null };
  const page = { count: 1, next: null, previous: null, results: [chat] };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json({ ...chat, messages: [] }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  await expect(users.getAIChats({ limit: 5, offset: 10 })).resolves.toEqual(
    page,
  );
  await expect(users.getAIChat(chat.id)).resolves.toMatchObject({
    messages: [],
  });
  await users.deleteAIChat(chat.id);
  expect(fetchMock).toHaveBeenNthCalledWith(
    1,
    `${api}/ai/chats/?limit=5&offset=10`,
    expect.objectContaining({ method: "GET" }),
  );
  expect(fetchMock).toHaveBeenNthCalledWith(
    3,
    `${api}/ai/chats/chat-id/`,
    expect.objectContaining({ method: "DELETE" }),
  );
});
