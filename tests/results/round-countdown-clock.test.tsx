// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useCountdown } from "@/components/rounds/RoundAutoCompletion";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("uses the current clock immediately when a deadline arrives after idle time", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T16:00:00Z"));
  const { result, rerender } = renderHook(
    ({ deadline }: { deadline: string | null }) => useCountdown(deadline, 0),
    { initialProps: { deadline: null as string | null } },
  );
  act(() => {
    vi.advanceTimersByTime(120000);
  });
  rerender({ deadline: "2026-10-28T16:07:00Z" });
  expect(result.current).toBe(300000);
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(result.current).toBe(299000);
});
