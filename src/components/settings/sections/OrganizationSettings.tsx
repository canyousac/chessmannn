import { useEffect, useState } from "react";
import { toastError } from "@/lib/errors/toast";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OrganizationLogoUploader } from "@/components/organization/OrganizationLogoUploader";
import { useOrganization } from "@/hooks/useOrganization";
import { updateOrganizationName } from "@/services/organization/organizations.functions";
import { SettingsSectionHeader } from "../primitives";

/** Organization identity for the currently authenticated organization only. */
export function OrganizationSettings() {
  const { organization, setOrganization } = useOrganization();
  const rename = useServerFn(updateOrganizationName);
  const [name, setName] = useState(organization?.name ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (organization && !organization.needsOnboarding) setName(organization.name);
  }, [organization]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await rename({ data: { name } });
      setOrganization(updated);
      toast.success("Organization updated");
    } catch (err) {
      toastError(err, "Could not update organization");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SettingsSectionHeader
        title="Organization"
        description="How players recognise your academy or club."
      />

      <Card className="rounded-2xl">
        <CardContent className="space-y-6 p-4 sm:p-6">
          <div className="space-y-3">
            <h3 className="type-subheadline font-medium">Organization logo</h3>
            <OrganizationLogoUploader />
          </div>

          <form className="space-y-2" onSubmit={save}>
            <Label htmlFor="org-name">Organization name</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="org-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Kings Chess Academy"
              />
              <Button type="submit" disabled={saving} data-save-shortcut>
                {saving ? "Saving…" : "Save"}
              </Button>
            </div>
            <p className="type-caption-1 text-muted-foreground">
              Website, description, contact and location are coming soon.
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
