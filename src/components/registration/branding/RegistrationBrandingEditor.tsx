import { FloatingSaveBar } from "@/components/ui/floating-save-bar";
import { useEffect, useRef, useState } from "react";
import { toastError } from "@/lib/errors/toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileText, ImageIcon, RotateCcw, Share2, Upload, User, Verified } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { SocialSharingSection } from "@/components/events/branding/SocialSharingSection";
import "@/styles/registration-details.css";

import { supabase } from "@/integrations/supabase/client";
import {
  emptyBranding,
  resolveEventBanner,
  type EventRegistrationBranding,
} from "@/lib/events/registration-branding";
import { DEFAULT_EVENT_BANNER } from "@/lib/events/default-banner";
import { EventDetailsSection } from "@/components/events/branding/EventDetailsSection";
import { getFormBranding, saveFormBranding } from "@/services/registration/formBranding.functions";
import { useOrganization } from "@/hooks/useOrganization";
import { LogoCropDialog } from "./LogoCropDialog";
import { updateEvent } from "@/services/events/events.functions";
import { SOCIAL_IMAGE_MAX_BYTES } from "@/lib/events/social-image";
import "@/styles/registration-branding-redesign.css";

import {
  clearUnsavedDraft,
  readUnsavedDraft,
  writeUnsavedDraft,
} from "@/lib/registration/unsaved-draft";

import { RegistrationContentSection } from "./RegistrationContentSection";
import { FeaturedEventsSection } from "@/components/events/FeaturedEventsSection";

const BUCKET = "event-banners";
const MAX_BYTES = 3 * 1024 * 1024;

interface EventDraft {
  start_date: string;
  end_date: string;
  venue: string;
  city: string;
  description: string;
}

interface UnsavedDisplayDetails {
  branding: EventRegistrationBranding;
  eventDraft?: EventDraft;
}

interface DisplayDetailsSaveInput {
  branding: EventRegistrationBranding;
  eventDraft: EventDraft;
  revision: number;
}

export interface RegistrationBrandingEditorProps {
  formId: string;
  organizationId: string;
  eventId?: string | null;
  tournamentId?: string | null;
  eventName?: string;
  eventDescription?: string;
  event?: {
    start_date: string | null;
    end_date: string | null;
    venue: string | null;
    city: string | null;
    description: string | null;
  };
}

export function RegistrationBrandingEditor({
  formId,
  organizationId,
  eventId = null,
  tournamentId = null,
  eventName = "",
  eventDescription = "",
  event,
}: RegistrationBrandingEditorProps) {
  const qc = useQueryClient();
  const { organization } = useOrganization();
  const readFn = useServerFn(getFormBranding);
  const saveFn = useServerFn(saveFormBranding);
  const updateEventFn = useServerFn(updateEvent);

  const query = useQuery({
    queryKey: ["registration-branding", formId],
    queryFn: () => readFn({ data: { formId } }),
  });

  const [draft, setDraft] = useState<EventRegistrationBranding>(emptyBranding);
  const [dirty, setDirtyState] = useState(false);
  const dirtyRef = useRef(false);
  const draftRevisionRef = useRef(0);
  const saveInFlightRef = useRef(false);
  const setDirty = (next: boolean) => {
    dirtyRef.current = next;
    setDirtyState(next);
  };
  const [uploading, setUploading] = useState(false);
  const [uploadingHost, setUploadingHost] = useState(false);
  const [uploadingSocial, setUploadingSocial] = useState(false);
  const [hostCropSource, setHostCropSource] = useState<string | null>(null);
  const draftRef = useRef<EventRegistrationBranding>(emptyBranding);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const hostLogoInputRef = useRef<HTMLInputElement>(null);
  const unsavedKey = `display-details:${formId}`;

  const [eventDraft, setEventDraft] = useState<EventDraft>({
    start_date: event?.start_date ?? "",
    end_date: event?.end_date ?? "",
    venue: event?.venue ?? "",
    city: event?.city ?? "",
    description: event?.description ?? "",
  });

  // Restore unsaved edits left behind when the organizer opened another page.
  // Runs before the server-sync effects below so they never overwrite them.
  useEffect(() => {
    const saved = readUnsavedDraft<UnsavedDisplayDetails>(unsavedKey);
    if (!saved) return;
    draftRef.current = saved.branding;
    setDraft(saved.branding);
    if (saved.eventDraft) setEventDraft(saved.eventDraft);
    setDirty(true);
  }, [unsavedKey]);

  useEffect(() => {
    if (query.data && !dirtyRef.current) {
      setDraft(query.data);
      setDirty(false);
    }
  }, [query.data]);

  const eventStart = event?.start_date ?? "";
  const eventEnd = event?.end_date ?? "";
  const eventVenue = event?.venue ?? "";
  const eventCity = event?.city ?? "";
  const eventDesc = event?.description ?? "";
  const hasEvent = Boolean(event);
  useEffect(() => {
    if (!hasEvent || dirtyRef.current) return;
    setEventDraft({
      start_date: eventStart,
      end_date: eventEnd,
      venue: eventVenue,
      city: eventCity,
      description: eventDesc,
    });
  }, [hasEvent, eventStart, eventEnd, eventVenue, eventCity, eventDesc]);

  // Keep a session copy of every unsaved edit until it is saved or reset.
  useEffect(() => {
    if (!dirty) return;
    writeUnsavedDraft(unsavedKey, { branding: draft, eventDraft } satisfies UnsavedDisplayDetails);
  }, [dirty, draft, eventDraft, unsavedKey]);

  const saveAll = useMutation({
    mutationFn: async (input: DisplayDetailsSaveInput) => {
      const savedBranding = await saveFn({ data: { formId, branding: input.branding } });
      const savedEvent = eventId
        ? await updateEventFn({
            data: {
              id: eventId,
              patch: {
                start_date: input.eventDraft.start_date || null,
                end_date: input.eventDraft.end_date || null,
                venue: input.eventDraft.venue,
                city: input.eventDraft.city,
                description: input.eventDraft.description,
              },
            },
          })
        : null;
      return { branding: savedBranding, event: savedEvent, revision: input.revision };
    },
    onSuccess: async ({ branding, event, revision }) => {
      const brandingKey = ["registration-branding", formId] as const;
      const eventKey = eventId ? (["event", eventId] as const) : null;
      await Promise.all([
        qc.cancelQueries({ queryKey: brandingKey, exact: true }),
        ...(eventKey ? [qc.cancelQueries({ queryKey: eventKey, exact: true })] : []),
      ]);
      qc.setQueryData(brandingKey, branding);
      if (eventKey && event) qc.setQueryData(eventKey, event);

      if (draftRevisionRef.current === revision) {
        clearUnsavedDraft(unsavedKey);
        draftRef.current = branding;
        setDraft(branding);
        if (event) {
          setEventDraft({
            start_date: event.start_date ?? "",
            end_date: event.end_date ?? "",
            venue: event.venue ?? "",
            city: event.city ?? "",
            description: event.description ?? "",
          });
        }
        setDirty(false);
      } else {
        setDirty(true);
      }
      toast.success("Registration branding and event details saved");
    },
    onError: (error: unknown) => toastError(error, "Could not save changes"),
    onSettled: () => {
      saveInFlightRef.current = false;
    },
  });

  draftRef.current = draft;

  const patch = (next: Partial<EventRegistrationBranding>) => {
    draftRevisionRef.current += 1;
    draftRef.current = { ...draftRef.current, ...next };
    setDraft((current) => ({ ...current, ...next }));
    setDirty(true);
  };

  const patchEventDraft = (next: EventDraft | ((current: EventDraft) => EventDraft)) => {
    draftRevisionRef.current += 1;
    setEventDraft(next);
    setDirty(true);
  };

  const submitSave = () => {
    if (saveInFlightRef.current || saveAll.isPending) return;
    saveInFlightRef.current = true;
    saveAll.mutate({ branding: draft, eventDraft, revision: draftRevisionRef.current });
  };

  const uploadBanner = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file");
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error("Image must be under 3MB");
      return;
    }
    setUploading(true);
    try {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
      const path = `${organizationId}/${formId}-banner-${Date.now()}.${extension}`;
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(path, file, { upsert: true, contentType: file.type });
      if (error) throw new Error(error.message);
      const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
      patch({ hero: { desktop: data.publicUrl, tablet: null, mobile: null } });
      toast.success("Banner uploaded — remember to save");
    } catch (error) {
      toastError(error, "We couldn't upload that file. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  const pickHostLogo = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file");
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error("Image must be under 3MB");
      return;
    }
    setHostCropSource((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(file);
    });
  };

  const closeHostCrop = () => {
    setHostCropSource((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
  };

  const uploadHostLogo = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file");
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error("Image must be under 3MB");
      return;
    }
    setUploadingHost(true);
    try {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "png";
      const path = `${organizationId}/${formId}-host-${Date.now()}.${extension}`;
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(path, file, { upsert: true, contentType: file.type });
      if (error) throw new Error(error.message);
      const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
      patch({ host: { ...draftRef.current.host, logo: data.publicUrl } });
      toast.success("Host logo uploaded — remember to save");
    } catch (error) {
      toastError(error, "We couldn't upload that file. Please try again.");
    } finally {
      setUploadingHost(false);
    }
  };

  const uploadSocialImage = async (file: File) => {
    if (file.size > SOCIAL_IMAGE_MAX_BYTES) {
      toast.error("Image must be under 3MB");
      return;
    }
    setUploadingSocial(true);
    try {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "png";
      const path = `${organizationId}/${formId}-social-${Date.now()}.${extension}`;
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(path, file, { upsert: true, contentType: file.type });
      if (error) throw new Error(error.message);
      const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
      patch({ social: { ...draft.social, image: data.publicUrl } });
      toast.success("Social preview image uploaded — remember to save");
    } catch (error) {
      toastError(error, "We couldn't upload that file. Please try again.");
    } finally {
      setUploadingSocial(false);
    }
  };

  if (query.isPending) {
    return <p className="type-subheadline text-muted-foreground">Loading branding…</p>;
  }

  return (
    <div className="registration-redesign registration-details-reference">
      <div className="ed rd-editor">
        <div className="col ecol rd-edit-column">
          {/* Event banner */}
          <section className="card">
            <div className="chd">
              <div>
                <h2 className="ct">Event banner</h2>
                <p className="sub">
                  Displayed on your public registration page and shared in social previews.
                </p>
              </div>
              <span className="ico">
                <ImageIcon />
              </span>
            </div>
            <div className="bnr" id="bnrE">
              <img
                src={resolveEventBanner(draft.hero) ?? DEFAULT_EVENT_BANNER}
                alt="Event banner"
              />
            </div>
            <div className="urow">
              <Button
                type="button"
                className="btn o sm"
                disabled={uploading}
                onClick={() => bannerInputRef.current?.click()}
              >
                <Upload className="size-[17px]" /> {uploading ? "Uploading..." : "Upload image"}
              </Button>
              <Button
                type="button"
                className="btn g sm"
                onClick={() => patch({ hero: { desktop: null, tablet: null, mobile: null } })}
              >
                Reset
              </Button>
              <small>Recommended 1200 × 630 px · JPG, PNG or WebP</small>
            </div>
            <input
              ref={bannerInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(e) => {
                void uploadBanner(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </section>

          {/* Hosted by */}
          <section className="card">
            <div className="chd">
              <div>
                <h2 className="ct">Hosted by</h2>
                <p className="sub">
                  Shown on the public registration page. Leave fields empty to use your organization
                  details.
                </p>
              </div>
              <span className="ico">
                <User />
              </span>
            </div>
            <div className="lrow">
              <span className="lgo">
                {draft.host.logo || organization?.logoUrl ? (
                  <img src={draft.host.logo ?? organization?.logoUrl ?? ""} alt="Host logo" />
                ) : draft.host.name ? (
                  draft.host.name.substring(0, 2).toUpperCase()
                ) : (
                  "?"
                )}
              </span>
              <Button
                type="button"
                className="btn o sm"
                disabled={uploadingHost}
                onClick={() => hostLogoInputRef.current?.click()}
              >
                <Upload className="size-[17px]" /> {uploadingHost ? "Uploading..." : "Upload logo"}
              </Button>
              {draft.host.logo && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-[var(--bad)] hover:text-[var(--bad)]"
                  onClick={() => patch({ host: { ...draft.host, logo: null } })}
                >
                  Remove
                </Button>
              )}
              <input
                ref={hostLogoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => {
                  pickHostLogo(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
            <div className="r2">
              <div className="fld">
                <label htmlFor="hN">Host name</label>
                <input
                  className="in"
                  id="hN"
                  placeholder="Your name or organization"
                  value={draft.host.name}
                  onChange={(e) => patch({ host: { ...draft.host, name: e.target.value } })}
                />
              </div>
              <div className="fld">
                <label htmlFor="hT">Tagline</label>
                <input
                  className="in"
                  id="hT"
                  placeholder="Leave empty to hide"
                  value={draft.host.tagline}
                  onChange={(e) => patch({ host: { ...draft.host, tagline: e.target.value } })}
                />
              </div>
            </div>
            <div className="r2">
              <div className="fld">
                <label htmlFor="hI">Instagram</label>
                <input
                  className="in"
                  id="hI"
                  placeholder="handle"
                  value={draft.host.instagram}
                  onChange={(e) => patch({ host: { ...draft.host, instagram: e.target.value } })}
                />
              </div>
              <div className="fld">
                <label htmlFor="hW">Website</label>
                <input
                  className="in"
                  id="hW"
                  placeholder="example.com"
                  value={draft.host.website}
                  onChange={(e) => patch({ host: { ...draft.host, website: e.target.value } })}
                />
              </div>
            </div>
            <div className="r2">
              <div className="fld">
                <label htmlFor="hP">Contact phone / WhatsApp</label>
                <input
                  className="in"
                  id="hP"
                  type="tel"
                  placeholder="+91 98765 43210"
                  value={draft.host.phone}
                  onChange={(e) => patch({ host: { ...draft.host, phone: e.target.value } })}
                />
              </div>
              <div className="fld">
                <label htmlFor="hE">Contact email</label>
                <input
                  className="in"
                  id="hE"
                  type="email"
                  placeholder="organizer@example.com"
                  value={draft.host.email}
                  onChange={(e) => patch({ host: { ...draft.host, email: e.target.value } })}
                />
              </div>
            </div>
            <div className="pan mt-1">
              <div className="swrow">
                <div className="tx">
                  <b>Show "Verified organiser" badge</b>
                </div>
                <Switch
                  aria-label="Show verified organiser badge"
                  checked={draft.host.verified}
                  onCheckedChange={(verified) => patch({ host: { ...draft.host, verified } })}
                />
              </div>
            </div>
          </section>

          {(eventId || tournamentId) && (
            <FeaturedEventsSection
              source={
                eventId
                  ? { kind: "event", id: eventId }
                  : { kind: "tournament", id: tournamentId ?? "" }
              }
              name={eventName}
            />
          )}
          {event && eventId && (
            <EventDetailsSection
              hideContent
              eventId={eventId}
              event={event}
              details={draft.details}
              localEvent={eventDraft}
              onLocalEventChange={patchEventDraft}
              onChange={(details) => patch({ details })}
            />
          )}
          {event && eventId && (
            <RegistrationContentSection
              about={eventDraft.description}
              terms={draft.details.terms}
              onAboutChange={(description) =>
                patchEventDraft((current) => ({ ...current, description }))
              }
              onTermsChange={(terms) => patch({ details: { ...draft.details, terms } })}
            />
          )}
          <SocialSharingSection
            social={draft.social}
            eventName={eventName}
            eventDescription={eventDescription}
            fallbackImage={resolveEventBanner(draft.hero) ?? DEFAULT_EVENT_BANNER}
            busy={uploadingSocial}
            onUpload={uploadSocialImage}
            onChange={(social) => patch({ social })}
          />
        </div>
      </div>

      {dirty && (
        <FloatingSaveBar
          discardLabel="Reset all"
          discardDisabled={saveAll.isPending}
          onDiscard={() => {
            if (saveInFlightRef.current) return;
            draftRevisionRef.current += 1;
            clearUnsavedDraft(unsavedKey);
            setDirty(false);
            if (query.data) {
              setDraft(query.data);
            }
            if (event) {
              setEventDraft({
                start_date: event.start_date ?? "",
                end_date: event.end_date ?? "",
                venue: event.venue ?? "",
                city: event.city ?? "",
                description: event.description ?? "",
              });
            }
          }}
          saveLabel="Save all changes"
          saving={saveAll.isPending}
          saveDisabled={uploading || uploadingHost || uploadingSocial}
          onSave={submitSave}
        />
      )}

      {hostCropSource && (
        <LogoCropDialog
          source={hostCropSource}
          onClose={closeHostCrop}
          onApply={async (file) => {
            await uploadHostLogo(file);
            closeHostCrop();
          }}
        />
      )}
    </div>
  );
}
