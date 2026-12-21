// Social sharing / Open Graph controls for the public event registration page.
//
// Purely additive: it edits the `social` block of the same branding document
// used by the banner and card-icon sections and is saved by the same
// "Save branding" flow. The uploaded image is never cropped or regenerated —
// it is stored and served exactly as the organizer uploaded it.

import { useRef, useState } from "react";
import { Share2, RotateCcw, Trash2, Upload } from "lucide-react";

import { BrandingSection } from "@/components/events/branding/BrandingSection";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PRODUCT_NAME } from "@/lib/brand";
import {
  SOCIAL_DESCRIPTION_TARGET,
  describeAspectRatio,
  isAcceptedSocialImageType,
} from "@/lib/events/social-image";
import { emptySocialBranding, type SocialBranding } from "@/lib/events/registration-branding";
import { cn } from "@/lib/utils";

export interface SocialSharingSectionProps {
  social: SocialBranding;
  /** Fallbacks shown as placeholders; never persisted. */
  eventName: string;
  eventDescription: string;
  fallbackImage: string;
  busy: boolean;
  onUpload: (file: File) => void | Promise<void>;
  onChange: (next: SocialBranding) => void;
}

export function SocialSharingSection({
  social,
  eventName,
  eventDescription,
  fallbackImage,
  busy,
  onUpload,
  onChange,
}: SocialSharingSectionProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);

  const set = (patch: Partial<SocialBranding>) => onChange({ ...social, ...patch });

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!isAcceptedSocialImageType(file.type)) {
      toast.error("Use a PNG, JPG or WebP image");
      return;
    }
    const measured = await measureImage(file).catch(() => null);
    setDimensions(measured);
    if (measured) {
      const ratio = describeAspectRatio(measured.width, measured.height);
      if (!ratio.recommended) {
        toast.warning(
          "Recommended size is 1200 × 630 (1.91:1). Your image may be cropped by some social platforms.",
        );
      }
    }
    await onUpload(file);
  };

  const length = social.description.length;
  const over = length > SOCIAL_DESCRIPTION_TARGET;
  const previewTitle = social.title.trim() || eventName || "Event";
  const previewDescription =
    social.description.trim() || eventDescription || `Register for ${previewTitle}.`;
  const previewImage = social.image ?? fallbackImage;

  return (
    <BrandingSection
      className="rd-social-sharing"
      title="Social sharing"
      icon={<Share2 className="size-3.5" />}
      description="Controls how this event appears when shared on WhatsApp, Facebook, X, and other platforms."
      collapsible
      defaultOpen={false}
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2.5">
          <Label className="type-caption-1 text-muted-foreground">Social preview image</Label>
          <img
            src={previewImage}
            alt="Current social preview image"
            className="aspect-[1200/630] w-full rounded-lg border border-hairline object-cover"
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            data-testid="social-image-input"
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
              <Upload /> {busy ? "Uploading…" : "Upload image"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!social.image}
              onClick={() => {
                set({ image: null });
                setDimensions(null);
              }}
            >
              <Trash2 /> Remove
            </Button>
          </div>
          <p className="text-muted-foreground type-caption-1">
            Recommended: 1200 × 630 px. This image is used when the public registration page is
            shared. It is stored exactly as uploaded — never cropped or regenerated.
          </p>
          {dimensions ? (
            <p className="text-muted-foreground type-caption-1">
              Detected: {dimensions.width} × {dimensions.height}
            </p>
          ) : null}
        </div>

        <div className="space-y-2.5">
          <Label className="type-caption-1 text-muted-foreground">Social preview</Label>
          <div className="overflow-hidden rounded-lg border border-hairline">
            <img
              src={previewImage}
              alt=""
              className="aspect-[1200/630] w-full object-cover"
              aria-hidden
            />
            <div className="space-y-1 p-3">
              <p className="truncate type-subheadline font-semibold">{previewTitle}</p>
              <p className="text-muted-foreground type-caption-1">{PRODUCT_NAME}</p>
              <p className="text-muted-foreground line-clamp-2 type-caption-1">
                {previewDescription}
              </p>
              {social.cta.trim() ? (
                <p className="text-primary pt-1 type-caption-1 font-medium">{social.cta.trim()}</p>
              ) : null}
            </div>
          </div>
          <p className="text-muted-foreground type-caption-1">
            Approximate preview. Each platform renders share cards slightly differently.
          </p>
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label className="type-caption-1 text-muted-foreground" htmlFor="social-title">
          Social title
        </Label>
        <Input
          id="social-title"
          value={social.title}
          placeholder={eventName || "Event name"}
          onChange={(e) => set({ title: e.target.value })}
        />
        <p className="text-muted-foreground type-caption-1">
          Optional. Defaults to the event name.
        </p>
      </div>

      <div className="grid gap-1.5">
        <Label className="type-caption-1 text-muted-foreground" htmlFor="social-description">
          Social description
        </Label>
        <Textarea
          id="social-description"
          rows={3}
          value={social.description}
          placeholder="Optional. Defaults to a generated description."
          onChange={(e) => set({ description: e.target.value })}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={cn("type-caption-1", over ? "text-text-warning" : "text-muted-foreground")}
            data-testid="social-description-counter"
          >
            {length} / {SOCIAL_DESCRIPTION_TARGET}
          </span>
          {over ? (
            <span className="type-caption-1 text-text-warning">
              Social previews may truncate longer descriptions.
            </span>
          ) : null}
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label className="type-caption-1 text-muted-foreground" htmlFor="social-cta">
          Call to action
        </Label>
        <Input
          id="social-cta"
          value={social.cta}
          placeholder="Register Now"
          onChange={(e) => set({ cta: e.target.value })}
        />
        <p className="text-muted-foreground type-caption-1">
          Shown in the preview card above only. Open Graph has no call-to-action tag, so this is
          never emitted as metadata.
        </p>
      </div>

      <div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            onChange(emptySocialBranding);
            setDimensions(null);
          }}
        >
          <RotateCcw /> Reset social metadata
        </Button>
      </div>
    </BrandingSection>
  );
}

/** Reads the intrinsic size of a chosen image without modifying the file. */
function measureImage(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
      URL.revokeObjectURL(url);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read image"));
    };
    image.src = url;
  });
}
