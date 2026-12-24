import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { createSemester } from "../story/semester";
import { people } from "../test-data/reports";
import { createPoster } from "./poster";
import type { Poster, PosterOptions } from "./poster";
import { usePoster } from "./use-poster";

vi.mock("./poster", () => ({ createPoster: vi.fn() }));

const semester = createSemester(people.typical);
const waiting: { options: PosterOptions; finish: () => Promise<void> }[] = [];
const revoked = new Set<string>();

beforeEach(() => {
  waiting.length = 0;
  revoked.clear();
  let id = 0;
  URL.revokeObjectURL = (url: string) => {
    revoked.add(url);
  };
  vi.mocked(createPoster).mockImplementation(
    async (_, options) =>
      new Promise<Poster>((resolve) => {
        waiting.push({
          options,
          finish: async () =>
            act(async () => {
              resolve({ blob: new Blob(), url: `blob:${(++id).toString()}` });
              await Promise.resolve();
            }),
        });
      }),
  );
});

async function finishAll() {
  for (let count = 0; count < 9; count++) {
    // One at a time: each of them keeps the main thread busy for a while.
    expect(waiting.length).toBeLessThanOrEqual(1);
    await waiting.shift()?.finish();
  }
}

it("never offers an image that was already given back", async () => {
  const { result, unmount } = renderHook(() => usePoster(semester, true));
  const offered = () =>
    Object.values(result.current.posters).map(({ url }) => url);
  await finishAll();
  expect(offered()).toHaveLength(2);
  const plain = offered();

  // On and off again, faster than anything can be drawn.
  for (const rank of [true, false]) {
    act(() => {
      result.current.setRank(rank);
    });
    expect(offered().filter((url) => revoked.has(url))).toEqual([]);
  }
  expect(offered()).toEqual(plain);
  await finishAll();
  expect(offered().filter((url) => revoked.has(url))).toEqual([]);

  // Everything is given back in the end, also what was not on show.
  act(() => {
    result.current.setRank(true);
  });
  await finishAll();
  const all = [...plain, ...offered()];
  expect(revoked.size).toBe(0);
  unmount();
  expect([...revoked].toSorted()).toEqual([...new Set(all)].toSorted());
});

it("waits until it may work", async () => {
  const { result, rerender } = renderHook(
    ({ enabled }) => usePoster(semester, enabled),
    { initialProps: { enabled: true } },
  );
  rerender({ enabled: false });
  await finishAll();
  expect(Object.keys(result.current.posters)).toEqual(["numbers"]);
  rerender({ enabled: true });
  await finishAll();
  expect(Object.keys(result.current.posters)).toEqual(["numbers", "hours"]);
});
