import { Palette } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useArtworkThemesEnabled } from "@/lib/features/artwork-themes";
import { SettingsSectionHeader } from "../primitives";

/** Experimental features the user can switch on or off on this device. */
export function TryNewFeaturesSettings() {
  const [artwork, setArtwork] = useArtworkThemesEnabled();
  return (
    <div className="space-y-6">
      <SettingsSectionHeader
        title="Try New Features"
        description="Preview upcoming features before they roll out to everyone. Choices apply to this device."
      />
      <div className="flex items-start gap-4 rounded-2xl border bg-card p-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
          <Palette className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <label htmlFor="feature-artwork-themes" className="type-subheadline font-medium">
              Artwork Themes
            </label>
            <span className="rounded-full bg-muted px-2 py-0.5 type-caption-2 text-muted-foreground">
              Beta
            </span>
          </div>
          <p className="mt-1 type-caption-1 text-muted-foreground">
            Choose theme colours and corner artwork for tournament and event cards, with a smooth
            animation when opening a card.
          </p>
        </div>
        <Switch id="feature-artwork-themes" checked={artwork} onCheckedChange={setArtwork} />
      </div>
    </div>
  );
}
