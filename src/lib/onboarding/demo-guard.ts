// Server-side read-only guarantee for the sample tournament. Every demo record
// (tournament, players, rounds, organization) uses this reserved UUID prefix
// and exists only in memory, so any server function call that references one
// is a demo action and is refused before it can reach the database.
import { createMiddleware } from "@tanstack/react-start";

import { DEMO_READ_ONLY_MESSAGE, DEMO_TOURNAMENT_ID } from "./demo-tournament";

export const DEMO_ID_PREFIX = "00000000-0000-4000-8000-0000000d";

export function referencesDemoRecord(data: unknown): boolean {
  if (data == null) return false;
  try {
    const text = JSON.stringify(data);
    return text.includes(DEMO_ID_PREFIX) || text.includes(DEMO_TOURNAMENT_ID);
  } catch {
    return false;
  }
}

export const demoReadOnlyGuard = createMiddleware({ type: "function" }).server(
  async ({ data, next }) => {
    if (referencesDemoRecord(data)) {
      throw Object.assign(new Error(DEMO_READ_ONLY_MESSAGE), { statusCode: 403 });
    }
    return next();
  },
);
