import { Camera, Scene } from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { compileInBackground } from "./compile-scene";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function setup() {
  const isReady = vi.fn(() => false);
  const compile = vi.fn();
  const onDone = vi.fn();
  let isStopped = false;
  void compileInBackground(
    { compile, info: { programs: [{ isReady }] } },
    new Scene(),
    new Camera(),
    () => isStopped,
  ).then(onDone);
  return {
    compile,
    isReady,
    onDone,
    stop: () => {
      isStopped = true;
    },
  };
}

it("waits until the shader is built", async () => {
  const { compile, isReady, onDone } = setup();
  expect(compile).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(200);
  expect(isReady).toHaveBeenCalled();
  expect(onDone).not.toHaveBeenCalled();

  isReady.mockReturnValue(true);
  await vi.advanceTimersByTimeAsync(50);
  expect(onDone).toHaveBeenCalledOnce();
});

it("leaves the program alone once stopped during the build", async () => {
  const { isReady, onDone, stop } = setup();
  await vi.advanceTimersByTimeAsync(200);
  stop();
  // What a disposed three.js program does.
  isReady.mockClear().mockImplementation(() => {
    throw new TypeError("disposed");
  });
  await vi.advanceTimersByTimeAsync(200);
  expect(isReady).not.toHaveBeenCalled();
  expect(onDone).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
