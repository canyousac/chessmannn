/** Queries only; mutations retain their existing no-retry behavior. */
export function retryRead(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  const status =
    error instanceof Response
      ? error.status
      : error && typeof error === "object" && "status" in error
        ? Number(error.status)
        : error && typeof error === "object" && "statusCode" in error
          ? Number(error.statusCode)
          : undefined;
  // Bad input, expired sessions and permissions need user action, not retries.
  if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) return false;
  if (error && typeof error === "object" && "code" in error) {
    const code = String(error.code);
    if (code === "42501" || code.startsWith("23") || code.startsWith("PGRST3")) return false;
  }
  return true;
}
