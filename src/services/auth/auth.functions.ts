import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { serverError } from "@/lib/server-error";
import {
  GENERIC_AUTH_ERROR,
  USERNAME_TAKEN_ERROR,
  isEmailIdentifier,
  isValidUsername,
  normalizeUsername,
  usernameError,
} from "@/lib/auth/username";

export interface IdentifierSession {
  accessToken: string;
  refreshToken: string;
}

/**
 * Sign in with either a username or an email address.
 *
 * Username resolution and the password grant both happen server-side; the
 * browser receives only session tokens. Every failure — unknown username,
 * unknown email, wrong password — returns the same generic message so the
 * endpoint cannot be used to enumerate accounts.
 */
export const signInWithIdentifier = createServerFn({ method: "POST" })
  .inputValidator((input: { identifier: string; password: string }) => ({
    identifier: String(input.identifier ?? "").trim(),
    password: String(input.password ?? ""),
  }))
  .handler(async ({ data }): Promise<IdentifierSession> => {
    const { emailForUsername, getPublishableServerClient } = await import("./auth.server");
    if (!data.identifier || !data.password) throw serverError(GENERIC_AUTH_ERROR, 400);

    let email: string | null = null;
    if (isEmailIdentifier(data.identifier)) {
      email = data.identifier.toLowerCase();
    } else if (isValidUsername(data.identifier)) {
      email = await emailForUsername(normalizeUsername(data.identifier));
    }
    if (!email) throw serverError(GENERIC_AUTH_ERROR, 400);

    const supabase = getPublishableServerClient();
    const { data: result, error } = await supabase.auth.signInWithPassword({
      email,
      password: data.password,
    });
    if (error || !result.session) throw serverError(GENERIC_AUTH_ERROR, 400);
    return {
      accessToken: result.session.access_token,
      refreshToken: result.session.refresh_token,
    };
  });

/**
 * Availability check for the signup form. Returns a boolean only — no email,
 * no account metadata — and runs through the anon-callable RPC.
 */
export const checkUsernameAvailable = createServerFn({ method: "POST" })
  .inputValidator((input: { username: string }) => ({
    username: normalizeUsername(String(input.username ?? "")),
  }))
  .handler(async ({ data }): Promise<{ available: boolean; error: string | null }> => {
    const reason = usernameError(data.username);
    if (reason) return { available: false, error: reason };
    const { getPublishableServerClient } = await import("./auth.server");
    const supabase = getPublishableServerClient();
    const { data: available, error } = await supabase.rpc("username_available", {
      _username: data.username,
    });
    if (error) throw serverError("Could not check that username right now.", 503);
    return available === true
      ? { available: true, error: null }
      : { available: false, error: USERNAME_TAKEN_ERROR };
  });

/**
 * Claims the normalized username for the signed-in caller. Uniqueness is
 * enforced by the database unique index, so two concurrent signups of the same
 * username cannot both succeed — the loser sees "Username is already taken.".
 */
export const claimUsername = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { username: string }) => ({
    username: normalizeUsername(String(input.username ?? "")),
  }))
  .handler(async ({ data, context }): Promise<{ username: string }> => {
    const reason = usernameError(data.username);
    if (reason) throw serverError(reason, 400);
    const { error } = await context.supabase.rpc("set_my_username", { _username: data.username });
    if (error) {
      if (error.code === "23505" || /duplicate key/i.test(error.message)) {
        throw serverError(USERNAME_TAKEN_ERROR, 409);
      }
      throw serverError("Could not save that username.", 400);
    }
    return { username: data.username };
  });
