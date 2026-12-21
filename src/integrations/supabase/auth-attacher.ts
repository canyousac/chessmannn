import { createMiddleware } from "@tanstack/react-start";
import { supabase } from "./client";

/**
 * Client-side functionMiddleware. Attaches the current Supabase access token
 * to every createServerFn call as Authorization: Bearer <token>.
 */
export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next, context }) => {
    if (typeof window === "undefined") return next({ context });
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token) {
        return next({
          context,
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    } catch {
      // fall through
    }
    return next({ context });
  },
);
