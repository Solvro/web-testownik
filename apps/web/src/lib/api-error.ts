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
      parsed.success ? parsed.data : undefined,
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
