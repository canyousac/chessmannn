import { useRef, useState } from "react";
import { toastError } from "@/lib/errors/toast";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { OrganizationAvatar } from "@/components/organization/OrganizationAvatar";
import { supabase } from "@/integrations/supabase/client";
import { LOGO_ACCEPTED_TYPES, squareCropImage } from "@/lib/image/square-crop";
import { useOrganization } from "@/hooks/useOrganization";
import { updateOrganizationLogo } from "@/services/organization/organizations.functions";

const BUCKET = "organization-logos";

/** Upload / preview / remove the organization logo (PNG, JPG or SVG). */
export function OrganizationLogoUploader() {
  const { organization, setOrganization } = useOrganization();
  const setLogo = useServerFn(updateOrganizationLogo);
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [pending, setPending] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!LOGO_ACCEPTED_TYPES.includes(file.type)) {
      toast.error("Use a PNG, JPG or SVG image.");
      return;
    }
    void (async () => {
      try {
        const blob = await squareCropImage(file);
        setPending(blob);
        setPreview((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(blob);
        });
      } catch (err) {
        toastError(err, "Could not read that image.");
      }
    })();
  };

  const clearPreview = () => {
    setPending(null);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
  };

  const save = async () => {
    if (!pending || !organization) return;
    setBusy(true);
    try {
      const ext =
        pending.type === "image/svg+xml" ? "svg" : pending.type === "image/jpeg" ? "jpg" : "png";
      const path = `${organization.id}/logo-${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(path, pending, { contentType: pending.type, upsert: true });
      if (error) throw new Error(error.message);
      const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
      const updated = await setLogo({ data: { logoUrl: data.publicUrl } });
      setOrganization(updated);
      clearPreview();
      toast.success("Organization logo updated");
    } catch (err) {
      toastError(err, "Could not upload the logo");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const updated = await setLogo({ data: { logoUrl: null } });
      setOrganization(updated);
      clearPreview();
      toast.success("Logo removed");
    } catch (err) {
      toastError(err, "Could not remove the logo");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <OrganizationAvatar
          name={organization?.name}
          logoUrl={preview ?? organization?.logoUrl}
          className="h-16 w-16 rounded-lg"
          textClassName="text-lg"
        />
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => inputRef.current?.click()}
            >
              {organization?.logoUrl || preview ? "Change logo" : "Upload logo"}
            </Button>
            {preview && (
              <>
                <Button type="button" size="sm" onClick={save} disabled={busy} data-save-shortcut>
                  {busy ? "Saving…" : "Save logo"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearPreview}
                  disabled={busy}
                >
                  Cancel
                </Button>
              </>
            )}
            {!preview && organization?.logoUrl && (
              <Button type="button" variant="ghost" size="sm" onClick={remove} disabled={busy}>
                Remove
              </Button>
            )}
          </div>
          <p className="type-caption-1 text-muted-foreground">
            PNG, JPG or SVG. Images are center-cropped to a square. Initials are used when no logo
            is set.
          </p>
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/svg+xml"
        className="sr-only"
        aria-label="Organization logo file"
        onChange={pick}
      />
    </div>
  );
}
