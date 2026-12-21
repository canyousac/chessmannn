import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

type NetworkStatus = {
  /** True only when the browser/device reports it is offline. */
  online: boolean;
  /** Re-reads `navigator.onLine`; returns the freshly observed value. */
  recheck: () => boolean;
};

const NetworkStatusContext = createContext<NetworkStatus | null>(null);

function readOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

export function useNetworkStatus(): NetworkStatus {
  const ctx = useContext(NetworkStatusContext);
  if (!ctx) throw new Error("useNetworkStatus must be used within NetworkStatusProvider");
  return ctx;
}

/**
 * Global browser connectivity state. This is intentionally limited to the
 * device's own network state (`navigator.onLine` + online/offline events).
 * Server, Supabase, HTTP and payment-gateway failures are NOT network state
 * and keep their existing error handling.
 */
export function NetworkStatusProvider({ children }: { children: ReactNode }) {
  // SSR renders the online branch; the effect syncs the real value on mount.
  const [online, setOnline] = useState(true);

  useEffect(() => {
    setOnline(readOnline());
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const recheck = useCallback(() => {
    const value = readOnline();
    setOnline(value);
    return value;
  }, []);

  return (
    <NetworkStatusContext.Provider value={{ online, recheck }}>
      {children}
    </NetworkStatusContext.Provider>
  );
}
