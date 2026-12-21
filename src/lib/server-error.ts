/**
 * Error type for server functions.
 *
 * A `Response` thrown from a `createServerFn` handler is delivered to the
 * client as a RESOLVED value (an opaque `Response` object), so `useMutation`
 * treats a failed operation as a success. Throwing an `Error` instead rejects
 * the call, so the UI can never render a success state for a failed operation.
 */
export class ServerFnError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ServerFnError";
    this.status = status;
  }
}

export function serverError(message: string, status = 400): ServerFnError {
  return new ServerFnError(message, status);
}
