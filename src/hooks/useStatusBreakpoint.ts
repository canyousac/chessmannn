import { useEffect, useLayoutEffect, useState } from "react";

export type StatusBreakpoint = "mobile" | "tablet" | "desktop";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

function readBreakpoint(): StatusBreakpoint {
  if (typeof window === "undefined") return "desktop";
  if (window.innerWidth < 640) return "mobile";
  if (window.innerWidth < 1024) return "tablet";
  return "desktop";
}

export function useStatusBreakpoint(): StatusBreakpoint {
  const [breakpoint, setBreakpoint] = useState<StatusBreakpoint>("desktop");

  useIsomorphicLayoutEffect(() => {
    const synchronize = () => {
      const next = readBreakpoint();
      setBreakpoint((current) => (current === next ? current : next));
    };
    const visualViewport = window.visualViewport;

    synchronize();
    window.addEventListener("resize", synchronize);
    visualViewport?.addEventListener("resize", synchronize);
    window.addEventListener("orientationchange", synchronize);

    return () => {
      window.removeEventListener("resize", synchronize);
      visualViewport?.removeEventListener("resize", synchronize);
      window.removeEventListener("orientationchange", synchronize);
    };
  }, []);

  return breakpoint;
}
