import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useOrganization } from "@/hooks/useOrganization";
import { initialsFor } from "@/services/organization/organization-identity";
import { SettingsSectionHeader, SettingsRow } from "../primitives";
import { UsernameSetting } from "./UsernameSetting";
import { LichessConnection } from "./LichessConnection";
import { OnlineEligibilityCard } from "@/components/online/OnlineEligibilityCard";

/**
 * Account identity. Username comes from the caller's own profile row
 * (`profiles_select_own`) and is edited through `UsernameSetting`, which writes
 * via the authenticated `set_my_username()` path.
 */
export function ProfileSettings() {
  const { organization, email, displayName } = useOrganization();
  const [username, setUsername] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const id = auth.user?.id;
      if (!id) return;
      const { data } = await supabase
        .from("profiles")
        .select("username")
        .eq("id", id)
        .maybeSingle();
      if (mounted) setUsername((data?.username as string | null) ?? null);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const primary = username ?? displayName ?? email?.split("@")[0] ?? "Organizer";

  return (
    <div className="space-y-6">
      <SettingsSectionHeader
        title="Profile"
        description="Your ChessManager account and workspace identity."
      />

      <Card className="rounded-2xl">
        <CardContent className="space-y-1 p-4 sm:p-6">
          <div className="flex min-w-0 items-center gap-4 pb-4">
            <span
              aria-hidden="true"
              className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"
            >
              {initialsFor(displayName ?? email)}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{primary}</span>
              <span className="block truncate type-subheadline text-muted-foreground">
                {organization?.name ?? "—"}
              </span>
            </span>
          </div>

          <UsernameSetting username={username} onUsernameChange={setUsername} />
          <SettingsRow label="Email" value={email ?? "—"} />
          <SettingsRow label="Organization" value={organization?.name ?? "—"} />
          <SettingsRow
            label="Organization role"
            value={<span className="capitalize">{organization?.role ?? "—"}</span>}
          />
          <SettingsRow label="Plan" value={<Badge variant="secondary">Free</Badge>} />
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardContent className="p-4 sm:p-6">
          <LichessConnection />
          <OnlineEligibilityCard />
        </CardContent>
      </Card>

      <p className="type-caption-1 text-muted-foreground">
        Password and two-factor authentication are coming soon.
      </p>
    </div>
  );
}
