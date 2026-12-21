// Photo control for image-only file fields.
//
// Where the photo goes depends on the surrounding screen, supplied through
// context so the shared renderer stays presentation-only:
//   - public registration  → uploads into the form's private photo slot
//   - organizer screens    → shows the saved photo through a signed URL
//   - participant self-edit→ read-only
//   - builder preview      → local-only (no provider): nothing is uploaded

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, Loader2, Trash2, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import type { NormalizedField } from "@/lib/registration/fieldRegistry";
import type { FieldValue } from "@/lib/registration/fieldTypes";
import { PHOTO_CONTENT_TYPES, validatePhotoFile } from "@/lib/registration/photo";
import {
  createRegistrationPhotoUpload,
  getRegistrationPhotoUrl,
} from "@/services/registration/registrationPhoto.functions";

export interface PhotoAnswer {
  path: string;
  name: string;
  size: number;
  mimeType?: string;
}

export interface RegistrationPhotoServices {
  /** `upload`: participants may pick a photo; `view`: show the saved one only. */
  mode: "upload" | "view";
  upload?: (file: File) => Promise<PhotoAnswer>;
  resolveUrl?: (path: string) => Promise<string | null>;
}

const RegistrationPhotoContext = createContext<RegistrationPhotoServices | null>(null);

export function RegistrationPhotoProvider({
  value,
  children,
}: {
  value: RegistrationPhotoServices;
  children: ReactNode;
}) {
  return (
    <RegistrationPhotoContext.Provider value={value}>{children}</RegistrationPhotoContext.Provider>
  );
}

/** Public registration: photos upload into the published form's private slot. */
export function PublicPhotoUploadProvider({
  formId,
  children,
}: {
  formId: string | null | undefined;
  children: ReactNode;
}) {
  if (!formId) return <>{children}</>;
  const services: RegistrationPhotoServices = {
    mode: "upload",
    upload: async (file) => {
      const slot = await createRegistrationPhotoUpload({
        data: { formId, contentType: file.type, size: file.size },
      });
      const { error } = await supabase.storage
        .from(slot.bucket)
        .uploadToSignedUrl(slot.path, slot.token, file, { contentType: file.type });
      if (error) throw new Error("Couldn't upload the photo. Please try again.");
      return { path: slot.path, name: file.name, size: file.size, mimeType: file.type };
    },
  };
  return <RegistrationPhotoProvider value={services}>{children}</RegistrationPhotoProvider>;
}

/** Organizer screens: the saved photo is shown, never replaced. */
export function OrganizerPhotoViewProvider({ children }: { children: ReactNode }) {
  const services: RegistrationPhotoServices = {
    mode: "view",
    resolveUrl: async (path) => (await getRegistrationPhotoUrl({ data: { path } })).url,
  };
  return <RegistrationPhotoProvider value={services}>{children}</RegistrationPhotoProvider>;
}

function asPhoto(value: FieldValue | undefined): PhotoAnswer | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, FieldValue>;
  if (typeof record["path"] !== "string" || typeof record["name"] !== "string") return null;
  return value as unknown as PhotoAnswer;
}

export function RegistrationPhotoField({
  field,
  controlId,
  value,
  disabled,
  describedBy,
  invalid,
  onChange,
}: {
  field: NormalizedField;
  controlId: string;
  value: FieldValue | undefined;
  disabled: boolean;
  describedBy: string | undefined;
  invalid: boolean;
  onChange: (key: string, value: FieldValue) => void;
}) {
  const services = useContext(RegistrationPhotoContext);
  const inputRef = useRef<HTMLInputElement>(null);
  const photo = asPhoto(value);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [remoteUrl, setRemoteUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canPick = !services || services.mode === "upload";
  const resolveUrl = services?.resolveUrl;
  const savedPath = photo?.path ?? null;

  useEffect(() => {
    if (!resolveUrl || !savedPath || localUrl) return;
    let active = true;
    resolveUrl(savedPath)
      .then((url) => {
        if (active) setRemoteUrl(url);
      })
      .catch(() => {
        if (active) setRemoteUrl(null);
      });
    return () => {
      active = false;
    };
  }, [resolveUrl, savedPath, localUrl]);

  useEffect(
    () => () => {
      if (localUrl) URL.revokeObjectURL(localUrl);
    },
    [localUrl],
  );

  async function pick(file: File | undefined) {
    if (!file) return;
    const issue = validatePhotoFile(file);
    if (issue) {
      setError(issue);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const answer: PhotoAnswer = services?.upload
        ? await services.upload(file)
        : { path: file.name, name: file.name, size: file.size, mimeType: file.type };
      setLocalUrl(URL.createObjectURL(file));
      onChange(field.key, { ...answer } as unknown as FieldValue);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't upload the photo.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const src = localUrl ?? (photo ? remoteUrl : null);

  return (
    <div
      className={`flex items-center gap-4 rounded-lg border border-dashed p-3 ${
        invalid ? "border-destructive" : "border-border"
      }`}
    >
      <div className="bg-muted text-muted-foreground flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-md">
        {busy ? (
          <Loader2 aria-hidden="true" className="size-6 animate-spin" />
        ) : src ? (
          <a href={src} target="_blank" rel="noreferrer" className="block size-full">
            <img src={src} alt={field.label} className="size-full object-cover" />
          </a>
        ) : (
          <Camera aria-hidden="true" className="size-7" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="truncate text-sm font-medium">
            {busy ? "Uploading…" : photo ? "Photo added" : "No photo yet"}
          </p>
          <p className="text-muted-foreground type-caption-1">
            {canPick ? "JPG, PNG or WebP, up to 5 MB" : photo ? photo.name : "Not provided"}
          </p>
        </div>
        {canPick ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || busy}
              onClick={() => inputRef.current?.click()}
            >
              <Upload aria-hidden="true" className="size-4" />
              {photo ? "Change photo" : "Upload photo"}
            </Button>
            {photo ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={disabled || busy}
                onClick={() => {
                  setLocalUrl(null);
                  setRemoteUrl(null);
                  onChange(field.key, null);
                }}
              >
                <Trash2 aria-hidden="true" className="size-4" />
                Remove
              </Button>
            ) : null}
            <input
              ref={inputRef}
              id={controlId}
              type="file"
              hidden
              accept={PHOTO_CONTENT_TYPES.join(",")}
              disabled={disabled || busy}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              onChange={(event) => void pick(event.target.files?.[0])}
            />
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive type-caption-1">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
