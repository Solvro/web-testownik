import { z } from "zod";

const envelope = z.object({
  type: z.enum(["validation_error", "client_error", "server_error"]),
  errors: z
    .array(
      z.object({
        code: z.string().min(1),
        detail: z.string().trim().min(1),
        attr: z.string().nullable(),
      }),
    )
    .min(1),
});

export type ApiErrorBody = z.infer<typeof envelope>;

// During rollout older servers can still return a single DRF error or a field map.
function legacyBody(value: unknown, status: number): ApiErrorBody | undefined {
  const record = z.record(z.string(), z.unknown()).safeParse(value);
  const data = record.success ? record.data : {};
  if ("errors" in data || "type" in data) {
    return undefined;
  }
  const code =
    typeof data.code === "string"
      ? data.code
      : data.error === "user_banned"
        ? "user_banned"
        : "invalid";
  const detail = [
    code === "user_banned" ? data.ban_reason : undefined,
    data.detail,
    data.message,
    data.error,
    code === "account_disabled" || code === "ai_disabled" ? code : undefined,
    Array.isArray(value) ? value[0] : undefined,
  ].find(
    (item): item is string => typeof item === "string" && item.trim() !== "",
  );
  if (detail !== undefined) {
    return {
      type: status >= 500 ? "server_error" : "client_error",
      errors: [{ code, detail, attr: null }],
    };
  }
  if (status === 400) {
    const errors = Object.entries(data).flatMap(([attribute, messages]) =>
      Array.isArray(messages)
        ? messages.flatMap((message: unknown) =>
            typeof message === "string"
              ? [{ code, detail: message, attr: attribute }]
              : [],
          )
        : [],
    );
    if (errors.length > 0) {
      return { type: "validation_error", errors };
    }
  }
  return undefined;
}

export class ApiError extends Error {
  readonly code: string | undefined;
  readonly type: ApiErrorBody["type"] | undefined;
  readonly errors: ApiErrorBody["errors"];

  constructor(
    readonly status: number,
    body?: ApiErrorBody,
  ) {
    const errors = body?.errors ?? [];
    const detail = errors
      .map((item) =>
        item.attr === null || item.attr === "non_field_errors"
          ? item.detail
          : `${item.attr}: ${item.detail}`,
      )
      .join(" ");
    super(detail || `Żądanie nie powiodło się (${status.toString()})`);
    this.name = "ApiError";
    this.code = errors[0]?.code;
    this.type = body?.type;
    this.errors = errors;
  }

  static async fromResponse(response: Response): Promise<ApiError> {
    const value: unknown = await response.json().catch(() => null);
    const parsed = envelope.safeParse(value);
    return new ApiError(
      response.status,
      parsed.success ? parsed.data : legacyBody(value, response.status),
    );
  }

  get banRedirect(): string | null {
    if (this.code !== "user_banned") {
      return null;
    }
    const query = new URLSearchParams({
      error: this.code,
      ban_reason: this.message,
    });
    return `/?${query.toString()}`;
  }
}
