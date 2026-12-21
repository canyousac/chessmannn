import { createFileRoute, Link, useRouter, useSearch } from "@tanstack/react-router";
import { toastError } from "@/lib/errors/toast";
import { useEffect, useState } from "react";
import { z } from "zod";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo";
import { GoogleAuthButton } from "@/components/auth/GoogleAuthButton";
import { localGreeting } from "@/lib/auth/greeting";
import { GENERIC_AUTH_ERROR, usernameError } from "@/lib/auth/username";
import { googleErrorMessage, startGoogleSignIn } from "@/lib/auth/google";
import {
  checkUsernameAvailable,
  claimUsername,
  signInWithIdentifier,
} from "@/services/auth/auth.functions";
import { toast } from "sonner";
import { MailCheck } from "lucide-react";

const searchSchema = z.object({
  redirect: z.string().optional(),
  mode: z.enum(["signin", "signup"]).optional(),
});

export const Route = createFileRoute("/auth")({
  validateSearch: (s) => searchSchema.parse(s),
  head: () => ({
    meta: [
      { title: "Sign in — ChessManager" },
      { name: "description", content: "Sign in or create an organizer account." },
      { property: "og:title", content: "Sign in — ChessManager" },
      { property: "og:description", content: "Sign in or create an organizer account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const router = useRouter();
  const { redirect, mode: initialMode } = useSearch({ from: "/auth" });
  const [mode, setMode] = useState<"signin" | "signup">(initialMode ?? "signin");
  const [identifier, setIdentifier] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [usernameIssue, setUsernameIssue] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [verifyEmail, setVerifyEmail] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  // Keep the SSR and first browser render identical, then switch to local time.
  const [greeting, setGreeting] = useState("Welcome 👋");
  useEffect(() => {
    setGreeting(localGreeting());
    const id = setInterval(() => setGreeting(localGreeting()), 60_000);
    return () => clearInterval(id);
  }, []);

  // OAuth return handling. The Supabase client parses the callback params
  // itself (detectSessionInUrl); this only surfaces provider errors and sends
  // an established session to the normal authenticated destination.
  useEffect(() => {
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
    const errorCode =
      url.searchParams.get("error") ??
      url.searchParams.get("error_code") ??
      hash.get("error") ??
      hash.get("error_code");
    if (errorCode) {
      toast.error(googleErrorMessage(errorCode));
      window.history.replaceState(
        {},
        "",
        url.pathname + (redirect ? `?redirect=${encodeURIComponent(redirect)}` : ""),
      );
      setGoogleLoading(false);
      return;
    }
    let active = true;
    const goHome = () => {
      if (!active) return;
      active = false;
      setLoading(true);
      // Drop the #access_token=... fragment Supabase leaves behind so the
      // tokens never linger in history or in a shared/copied URL.
      if (window.location.hash) {
        window.history.replaceState({}, "", window.location.pathname + window.location.search);
      }
      void router.navigate({ to: redirect ?? "/workspace/tournaments" });
    };
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session) goHome();
    });
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) return goHome();
      // Fallback: if the client's automatic URL detection missed the OAuth
      // return (tokens still in the fragment, or a PKCE ?code=), finish the
      // sign-in explicitly instead of leaving the user on the sign-in form.
      const accessToken = hash.get("access_token");
      const refreshToken = hash.get("refresh_token");
      const code = url.searchParams.get("code");
      try {
        if (accessToken && refreshToken) {
          const { data: set, error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
          if (set.session) goHome();
        } else if (code) {
          const { data: ex, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
          if (ex.session) goHome();
        }
      } catch (err) {
        if (active) toastError(err, googleErrorMessage(null));
      }
    })();
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [redirect, router]);

  const onGoogleClick = async () => {
    setGoogleLoading(true);
    try {
      await startGoogleSignIn(redirect);
    } catch (err) {
      setGoogleLoading(false);
      toastError(err, googleErrorMessage(null));
    }
  };

  const signIn = useServerFn(signInWithIdentifier);
  const checkUsername = useServerFn(checkUsernameAvailable);
  const claim = useServerFn(claimUsername);

  const onUsernameBlur = async () => {
    if (!username.trim()) {
      setUsernameIssue(null);
      return;
    }
    const local = usernameError(username);
    if (local) {
      setUsernameIssue(local);
      return;
    }
    try {
      const result = await checkUsername({ data: { username } });
      setUsernameIssue(result.error);
    } catch {
      setUsernameIssue(null);
    }
  };

  const completeSignIn = async (id: string, pw: string) => {
    const session = await signIn({ data: { identifier: id, password: pw } });
    const { data: setData, error } = await supabase.auth.setSession({
      access_token: session.accessToken,
      refresh_token: session.refreshToken,
    });
    if (error) throw new Error(GENERIC_AUTH_ERROR);
    const pending = setData.user?.user_metadata?.pending_username;
    if (typeof pending === "string" && pending) {
      try {
        await claim({ data: { username: pending } });
        await supabase.auth.updateUser({ data: { pending_username: null } });
      } catch {
        // Username taken meanwhile or already set; user can pick one in Settings.
      }
    }
    await router.navigate({ to: redirect ?? "/workspace/tournaments" });
  };

  const onVerified = async () => {
    if (!verifyEmail) return;
    setVerifyBusy(true);
    try {
      await completeSignIn(verifyEmail, password);
    } catch {
      toast.error("Your email isn't verified yet. Open the link we sent, then try again.");
      setVerifyBusy(false);
    }
  };

  const onResend = async () => {
    if (!verifyEmail) return;
    setResending(true);
    const { error } = await supabase.auth.resend({
      type: "signup",
      email: verifyEmail,
      options: { emailRedirectTo: `${window.location.origin}/auth` },
    });
    setResending(false);
    if (error) toastError(error, "Could not resend the email. Please try again shortly.");
    else toast.success("Verification email sent again.");
  };

  const leaveVerify = () => {
    if (verifyEmail) setIdentifier(verifyEmail);
    setVerifyEmail(null);
    setPassword("");
    setMode("signin");
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (mode === "signup") {
        const local = usernameError(username);
        if (local) {
          setUsernameIssue(local);
          throw new Error(local);
        }
        const availability = await checkUsername({ data: { username } });
        if (!availability.available) {
          setUsernameIssue(availability.error);
          throw new Error(availability.error ?? "Username is not available.");
        }
        const { data: signUpData, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth`,
            data: { pending_username: username },
          },
        });
        if (error) throw error;
        if (!signUpData.session) {
          // Email confirmation is on: show the check-inbox step. The username
          // is kept in account metadata and claimed on first sign-in.
          setVerifyEmail(email);
          setLoading(false);
          return;
        }
        // The database unique index is the real guard: a concurrent signup of
        // the same username fails here rather than creating a duplicate.
        await claim({ data: { username } });
        toast.success("Account created. You are now signed in.");
        await router.navigate({ to: redirect ?? "/workspace/tournaments" });
      } else {
        await completeSignIn(identifier, password);
      }
    } catch (err) {
      toastError(err, GENERIC_AUTH_ERROR);
      setLoading(false);
    }
  };

  const isSignIn = mode === "signin";

  return (
    <main className="min-h-screen bg-background text-foreground lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      {/* Brand / illustration side */}
      <aside
        aria-label="ChessManager"
        className="relative order-2 hidden overflow-hidden border-t border-border bg-card px-8 py-10 sm:flex sm:flex-col lg:order-1 lg:min-h-screen lg:border-r lg:border-t-0 lg:px-14 lg:py-12"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklab,var(--primary)_14%,transparent),transparent_60%)]"
        />
        <div className="relative flex items-start justify-between">
          <ChessManagerLogo className="h-8 w-auto" />
        </div>
        <div className="relative mt-8 max-w-md lg:mt-12">
          <h2 className="font-display text-3xl font-semibold leading-[1.1] tracking-tight lg:text-[2.5rem]">
            Run the tournament.
            <br />
            <span className="text-muted-foreground">Skip the spreadsheet.</span>
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground lg:text-base">
            Pairings, standings, registrations and results — one workspace for your whole organizing
            team.
          </p>
        </div>
        <div className="relative mt-8 flex min-h-0 flex-1 items-end lg:mt-6">
          <div
            role="img"
            aria-label="Illustration of organizers running a chess tournament with ChessManager"
            className="mx-auto aspect-square w-full max-w-[26rem] bg-foreground lg:max-w-[34rem]"
            style={{
              maskImage: "url(/chessmanager-hero-illustration.svg)",
              WebkitMaskImage: "url(/chessmanager-hero-illustration.svg)",
              maskRepeat: "no-repeat",
              WebkitMaskRepeat: "no-repeat",
              maskSize: "contain",
              WebkitMaskSize: "contain",
              maskPosition: "center",
              WebkitMaskPosition: "center",
            }}
          />
        </div>
      </aside>

      {/* Form side */}
      <section className="order-1 flex min-h-screen flex-col px-5 py-8 sm:px-10 lg:order-2 lg:min-h-0 lg:px-16 lg:py-12">
        <header className="flex items-center justify-between lg:justify-end">
          <ChessManagerLogo className="h-8 w-auto lg:hidden" />
          <p className="text-sm text-muted-foreground">{greeting}</p>
        </header>

        <div className="flex flex-1 items-center py-10">
          {verifyEmail ? (
            <div className="mx-auto w-full max-w-[26rem] text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
                <MailCheck className="h-7 w-7" aria-hidden="true" />
              </div>
              <h1 className="mt-6 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
                Check your inbox
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                We sent a verification link to{" "}
                <span className="font-medium text-foreground">{verifyEmail}</span>. Open it to
                verify your email, then return here.
              </p>
              <Button
                type="button"
                className="mt-8 h-11 w-full text-base"
                disabled={verifyBusy}
                onClick={() => void onVerified()}
              >
                {verifyBusy ? "Checking…" : "I've verified my email"}
              </Button>
              <p className="mt-6 text-sm text-muted-foreground">
                Didn't get an email?{" "}
                <button
                  type="button"
                  disabled={resending}
                  className="rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                  onClick={() => void onResend()}
                >
                  {resending ? "Sending…" : "Resend"}
                </button>
              </p>
              <button
                type="button"
                className="mt-4 rounded-sm text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={leaveVerify}
              >
                Back to sign in
              </button>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[26rem]">
              <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">
                {isSignIn ? "Welcome back" : "Create your account"}
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {isSignIn
                  ? "Sign in to continue to your tournaments."
                  : "Set up your organizer account in under a minute."}
              </p>

              <div className="mt-8 space-y-5">
                <GoogleAuthButton
                  onClick={() => void onGoogleClick()}
                  loading={googleLoading}
                  className="h-11"
                />
                <div className="flex items-center gap-3">
                  <span className="h-px flex-1 bg-border" />
                  <span className="text-xs uppercase tracking-wide text-muted-foreground">or</span>
                  <span className="h-px flex-1 bg-border" />
                </div>

                <form className="space-y-5" onSubmit={onSubmit}>
                  {isSignIn ? (
                    <div className="space-y-2">
                      <Label htmlFor="identifier">Username or email</Label>
                      <Input
                        id="identifier"
                        type="text"
                        autoComplete="username"
                        placeholder="Enter your username or email"
                        required
                        className="h-11"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <Label htmlFor="username">Username</Label>
                        <Input
                          id="username"
                          type="text"
                          autoComplete="username"
                          placeholder="Enter username"
                          required
                          className="h-11"
                          value={username}
                          aria-invalid={usernameIssue ? true : undefined}
                          aria-describedby={usernameIssue ? "username-error" : undefined}
                          onChange={(e) => {
                            setUsername(e.target.value);
                            setUsernameIssue(null);
                          }}
                          onBlur={() => void onUsernameBlur()}
                        />
                        {usernameIssue && (
                          <p id="username-error" role="alert" className="text-sm text-destructive">
                            {usernameIssue}
                          </p>
                        )}
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="email">Email</Label>
                        <Input
                          id="email"
                          type="email"
                          autoComplete="email"
                          placeholder="Enter email"
                          required
                          className="h-11"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                        />
                      </div>
                    </>
                  )}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="password">Password</Label>
                      {isSignIn && (
                        <Button
                          variant="link"
                          size="sm"
                          className="h-auto px-0 py-0 text-sm"
                          asChild
                        >
                          <Link to="/forgot-password" tabIndex={-1}>
                            Forgot password?
                          </Link>
                        </Button>
                      )}
                    </div>
                    <PasswordInput
                      id="password"
                      autoComplete={isSignIn ? "current-password" : "new-password"}
                      placeholder={isSignIn ? "Enter password" : "At least 8 characters"}
                      required
                      minLength={8}
                      className="h-11"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  <Button type="submit" className="h-11 w-full text-base" disabled={loading}>
                    {loading ? "Please wait…" : isSignIn ? "Sign in" : "Create account"}
                  </Button>
                </form>

                <p className="pt-2 text-center text-sm text-muted-foreground">
                  {isSignIn ? "Don't have an account? " : "Already have an account? "}
                  <button
                    type="button"
                    className="font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                    onClick={() => setMode(isSignIn ? "signup" : "signin")}
                  >
                    {isSignIn ? "Sign up" : "Sign in"}
                  </button>
                </p>
              </div>
            </div>
          )}
        </div>

        <footer className="text-xs text-muted-foreground">
          <p>chessmanager.in · Chess tournament management</p>
        </footer>
      </section>
    </main>
  );
}
