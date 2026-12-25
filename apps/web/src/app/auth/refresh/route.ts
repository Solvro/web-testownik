import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { env } from "@/env";
import { API_URL } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { AUTH_COOKIES } from "@/lib/auth";

function refreshFailure(status: number, error?: ApiError) {
  const type = error?.type ?? (status >= 500 ? "server_error" : "client_error");
  const errors =
    error !== undefined && error.errors.length > 0
      ? error.errors
      : [
          {
            code: status === 401 ? "not_authenticated" : "refresh_failed",
            detail: "Refresh failed",
            attr: null,
          },
        ];
  const response = NextResponse.json(
    { type, errors },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
  if (status === 401) {
    for (const name of [
      AUTH_COOKIES.ACCESS_TOKEN,
      AUTH_COOKIES.REFRESH_TOKEN,
    ]) {
      response.cookies.delete({ name, domain: env.JWT_COOKIE_DOMAIN });
    }
  }
  return response;
}

export async function POST() {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get(AUTH_COOKIES.REFRESH_TOKEN)?.value;

  if (refreshToken === undefined || refreshToken.trim() === "") {
    return refreshFailure(401);
  }

  try {
    const backendResponse = await fetch(`${API_URL}/token/refresh/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh: refreshToken }),
    });

    if (!backendResponse.ok) {
      const error = await ApiError.fromResponse(backendResponse);
      return refreshFailure(backendResponse.status, error);
    }

    const result = NextResponse.json({ success: true });
    const setCookieHeaders = backendResponse.headers.getSetCookie();
    for (const cookie of setCookieHeaders) {
      result.headers.append("Set-Cookie", cookie);
    }

    return result;
  } catch {
    return refreshFailure(500);
  }
}
