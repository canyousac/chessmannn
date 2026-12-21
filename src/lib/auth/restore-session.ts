import { retryRead } from "@/lib/errors/query-retry";

/** Read-only session restoration: never sign out or redirect on a failed read. */
export async function restoreSession<T extends { data: unknown; error: unknown }>(
  read: () => Promise<T>,
  wait: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 1000)),
): Promise<T["data"]> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await read();
      if (result.error) throw result.error;
      return result.data;
    } catch (error) {
      console.info("[ChessManager deployment]", {
        event: "auth_restoration_failure",
        retry: retryRead(attempt, error),
      });
      if (!retryRead(attempt, error)) throw error;
      await wait();
    }
  }
}
