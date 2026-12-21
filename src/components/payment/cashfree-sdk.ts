// Cashfree Phase 5 — browser-side SDK loader (client only).
//
// The hosted checkout is opened by Cashfree's own JS SDK with a short-lived
// payment session id issued server-side. No credential, no app id and no secret
// is ever present in the browser: the session id is the only handle.

const SDK_URL = "https://sdk.cashfree.com/js/v3/cashfree.js";

export interface CashfreeCheckoutOptions {
  paymentSessionId: string;
  redirectTarget?: "_self" | "_blank" | "_modal";
}

interface CashfreeSdkInstance {
  checkout: (options: CashfreeCheckoutOptions) => Promise<unknown> | void;
}

type CashfreeFactory = (options: { mode: "sandbox" | "production" }) => CashfreeSdkInstance;

let loader: Promise<CashfreeFactory> | null = null;

function existingFactory(): CashfreeFactory | null {
  const factory = (globalThis as { Cashfree?: unknown }).Cashfree;
  return typeof factory === "function" ? (factory as CashfreeFactory) : null;
}

/** Loads the SDK once per page. Rejects when the script cannot be loaded. */
export function loadCashfreeSdk(): Promise<CashfreeFactory> {
  const ready = existingFactory();
  if (ready) return Promise.resolve(ready);
  if (loader) return loader;

  loader = new Promise<CashfreeFactory>((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error("The payment SDK can only be loaded in a browser."));
      return;
    }
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = () => {
      const factory = existingFactory();
      if (factory) resolve(factory);
      else reject(new Error("The payment SDK did not initialise."));
    };
    script.onerror = () => {
      loader = null;
      reject(new Error("The payment SDK could not be loaded. Check your connection."));
    };
    document.head.appendChild(script);
  });
  return loader;
}

/**
 * Opens the hosted checkout. `_self` keeps the flow inside the same tab, so the
 * provider returns the payer to our server-built return URL.
 */
export async function openCashfreeCheckout(
  paymentSessionId: string,
  mode: "sandbox" | "production" = "sandbox",
): Promise<void> {
  const factory = await loadCashfreeSdk();
  const sdk = factory({ mode });
  await sdk.checkout({ paymentSessionId, redirectTarget: "_self" });
}
