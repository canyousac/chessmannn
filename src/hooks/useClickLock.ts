import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Synchronous click guard: the first click runs, any repeat click within
 * `ms` is ignored even before React re-renders the disabled state.
 */
export function useClickLock(ms = 2000) {
  const lockedRef = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [locked, setLocked] = useState(false);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const guard = useCallback(
    (fn: () => void) => {
      if (lockedRef.current) return;
      lockedRef.current = true;
      setLocked(true);
      timer.current = setTimeout(() => {
        lockedRef.current = false;
        setLocked(false);
      }, ms);
      fn();
    },
    [ms],
  );

  return { locked, guard };
}
