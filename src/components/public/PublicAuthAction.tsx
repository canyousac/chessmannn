import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { LogIn, UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

/**
 * Login entry for the public discovery header. Reuses the existing /auth flow
 * (email + Google) and returns visitors to the page they came from. Signed-in
 * visitors get the existing workspace control instead.
 */
export function PublicAuthAction() {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let active = true;
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) setSignedIn(Boolean(data.session));
      })
      .catch(() => {
        if (active) setSignedIn(false);
      });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setSignedIn(Boolean(session));
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const actionClass =
    "td-auth-action h-9 shrink-0 gap-1.5 rounded-full px-3 text-sm font-medium text-foreground hover:bg-muted/60 hover:text-foreground";

  if (signedIn) {
    return (
      <Button asChild variant="ghost" size="sm" className={actionClass}>
        <Link to="/workspace/tournaments" aria-label="Open your ChessManager workspace">
          <UserRound className="size-4" aria-hidden="true" />
          <span>Workspace</span>
        </Link>
      </Button>
    );
  }

  const redirect =
    typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : "/tournaments";

  return (
    <Button asChild variant="ghost" size="sm" className={actionClass}>
      <Link to="/auth" search={{ redirect }} aria-label="Login to ChessManager">
        <LogIn className="size-4" aria-hidden="true" />
        <span>Login</span>
      </Link>
    </Button>
  );
}
