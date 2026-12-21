import { toast } from "sonner";
import { GENERIC_ERROR, logTechnicalError, toUserMessage } from "./user-error";

/**
 * The single way the app reports a failure to a user: developers keep the raw
 * error in the console, the organizer sees one short, actionable sentence.
 */
export function toastError(
  error: unknown,
  fallback: string = GENERIC_ERROR,
  options?: { context?: string; description?: string },
): string {
  const message = toUserMessage(error, fallback);
  logTechnicalError(options?.context ?? "error", error);
  toast.error(message, options?.description ? { description: options.description } : undefined);
  return message;
}
