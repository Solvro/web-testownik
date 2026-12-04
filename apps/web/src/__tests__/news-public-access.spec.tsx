import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useAutoGuest } from "@/hooks/use-auto-guest";

const { pathname, replace } = vi.hoisted(() => ({
  pathname: { current: "/news" },
  replace: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
  useRouter: () => ({ replace }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each(["/news", "/news/nowosci"])(
  "reads %s without creating a guest account or redirecting to login",
  (path) => {
    pathname.current = path;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    renderHook(() => {
      useAutoGuest(null);
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  },
);
