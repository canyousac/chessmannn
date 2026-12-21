import "./lib/env-alias";
import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "./integrations/supabase/auth-attacher";
import { demoReadOnlyGuard } from "./lib/onboarding/demo-guard";

const errorMiddleware = createMiddleware().server(async ({ next, handlerType }) => {
  try {
    return await next();
  } catch (error) {
    // Server-function failures must reject on the client. Returning an HTML
    // error page here would resolve the call and let the UI render a success
    // state for a failed operation.
    if (handlerType === "serverFn") throw error;
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    // Response thrown by requireSupabaseAuth (e.g. 401) — bubble up unchanged.
    if (error instanceof Response) throw error;
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware, csrfMiddleware],
  functionMiddleware: [attachSupabaseAuth, demoReadOnlyGuard],
}));
