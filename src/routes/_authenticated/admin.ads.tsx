import { adHost, adLocalTime, adSchedule } from "@/lib/ads/admin-presentation";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import {
  AdsEditor,
  AdDraftPreview,
  AdEditorSection,
  AdsListHeader,
  AdsEmpty,
  AdStatusBadge,
} from "@/components/ads/AdsAdminUI";
import { listAdminCampaigns } from "@/services/ads/campaigns.functions";
import { CampaignAdmin } from "@/components/ads/CampaignAdmin";
import { supabase } from "@/integrations/supabase/client";
import { AD_SLOTS, AD_SLOT_LABELS, type AdSlot, type PromoAd } from "@/lib/ads/ads";
import { deleteAd, listAdminAds, saveAd, setAdActive } from "@/services/ads/ads.functions";
import { ApprovedDomainsPanel } from "@/components/ads/ApprovedDomainsPanel";
import { adPushBlocker } from "@/lib/ads/ads";

const DESCRIPTION = "Administrator: sponsored cards shown on public tournament pages.";

export const Route = createFileRoute("/_authenticated/admin/ads")({
  head: () => ({
    meta: [
      { title: "Sponsored cards — ChessManager" },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: "Sponsored cards — ChessManager" },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdsAdminPage,
});

interface Draft {
  id?: string;
  name: string;
  image_url: string;
  headline: string;
  cta_label: string;
  destination_url: string;
  is_active: boolean;
  starts_at: string;
  ends_at: string;
  slots: AdSlot[];
}

const EMPTY: Draft = {
  name: "",
  image_url: "",
  headline: "",
  cta_label: "Learn more",
  destination_url: "https://www.uber.com/",
  is_active: false,
  starts_at: "",
  ends_at: "",
  slots: [],
};

const toLocal = adLocalTime;
const toIso = (local: string) => (local ? new Date(local).toISOString() : null);

function fromAd(ad: PromoAd): Draft {
  return {
    id: ad.id,
    name: ad.name,
    image_url: ad.image_url,
    headline: ad.headline ?? "",
    cta_label: ad.cta_label,
    destination_url: ad.destination_url,
    is_active: ad.is_active,
    starts_at: toLocal(ad.starts_at),
    ends_at: toLocal(ad.ends_at),
    slots: ad.slots.filter((s): s is AdSlot => (AD_SLOTS as readonly string[]).includes(s)),
  };
}

function AdsAdminPage() {
  const qc = useQueryClient();
  const list = useServerFn(listAdminAds);
  const save = useServerFn(saveAd);
  const remove = useServerFn(deleteAd);
  const ads = useQuery({ queryKey: ["admin-ads"], queryFn: () => list(), retry: false });
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [uploading, setUploading] = useState(false);
  const [tab, setTab] = useState<"cards" | "campaigns">("cards");
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [initial, setInitial] = useState<Draft>(EMPTY);
  const [confirm, setConfirm] = useState<{ kind: "push" | "stop" | "delete"; ad: PromoAd } | null>(
    null,
  );
  const campaignList = useServerFn(listAdminCampaigns);
  const campaigns = useQuery({
    queryKey: ["admin-campaigns"],
    queryFn: () => campaignList(),
    retry: false,
  });
  const openEditor = (value: Draft) => {
    document.getElementById("ads-editor-return")?.removeAttribute("id");
    document.activeElement?.setAttribute("id", "ads-editor-return");
    setDraft(value);
    setInitial(value);
    setEditing(true);
  };
  const closeEditor = () => {
    setEditing(false);
    setDraft(EMPTY);
  };

  const saveMut = useMutation({
    mutationFn: () =>
      save({
        data: {
          id: draft.id,
          name: draft.name,
          image_url: draft.image_url,
          headline: draft.headline || null,
          cta_label: draft.cta_label,
          destination_url: draft.destination_url,
          is_active: draft.is_active,
          starts_at: toIso(draft.starts_at),
          ends_at: toIso(draft.ends_at),
          slots: draft.slots,
        },
      }),
    onSuccess: () => {
      toast.success("Saved");
      closeEditor();
      void qc.invalidateQueries({ queryKey: ["admin-ads"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const toggle = useServerFn(setAdActive);
  const activeMut = useMutation({
    mutationFn: (v: { id: string; active: boolean }) => toggle({ data: v }),
    onSuccess: (_r, v) => {
      toast.success(v.active ? "Card is live" : "Card stopped");
      setConfirm(null);
      void qc.invalidateQueries({ queryKey: ["admin-ads"] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not update the card."),
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: () => {
      setConfirm(null);
      toast.success("Card deleted");
      void qc.invalidateQueries({ queryKey: ["admin-ads"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function upload(file: File) {
    setUploading(true);
    const path = `${crypto.randomUUID()}-${file.name.replace(/[^a-z0-9.]+/gi, "-")}`;
    const { error } = await supabase.storage.from("promo-ads").upload(path, file, {
      contentType: file.type,
    });
    setUploading(false);
    if (error) return toast.error(error.message);
    const { data } = supabase.storage.from("promo-ads").getPublicUrl(path);
    setDraft((d) => ({ ...d, image_url: data.publicUrl }));
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <main className="ads-admin">
      <h1 className="ads-admin-heading">Ads</h1>
      <div className="ads-admin-tabs" role="tablist" aria-label="Ad types">
        <Button
          id="cards-tab"
          role="tab"
          aria-selected={tab === "cards"}
          aria-controls="cards-panel"
          variant="ghost"
          onClick={() => setTab("cards")}
        >
          Sponsored cards<span className="ads-tab-count">{ads.data?.length ?? 0}</span>
        </Button>
        <Button
          id="campaigns-tab"
          role="tab"
          aria-selected={tab === "campaigns"}
          aria-controls="campaigns-panel"
          variant="ghost"
          onClick={() => setTab("campaigns")}
        >
          Full-page campaigns
          <span className="ads-tab-count">
            {campaigns.data?.filter((c) => !c.archived_at).length ?? 0}
          </span>
        </Button>
      </div>
      {tab === "cards" ? (
        <section id="cards-panel" role="tabpanel" aria-labelledby="cards-tab">
          <ApprovedDomainsPanel />
          <div className="ads-list">
            <AdsListHeader
              title="Existing cards"
              label="New card"
              onAdd={() => openEditor(EMPTY)}
            />
            {ads.error ? (
              <p className="p-5 text-sm text-destructive" role="alert">
                {ads.error.message}
              </p>
            ) : ads.isPending ? (
              <p className="p-5 text-sm text-muted-foreground" role="status">
                Loading cards…
              </p>
            ) : null}
            {ads.data?.length === 0 ? (
              <AdsEmpty
                title="No sponsored cards yet"
                label="New card"
                onAdd={() => openEditor(EMPTY)}
              />
            ) : null}
            <ul>
              {ads.data?.map((ad) => {
                const now = new Date();
                const status = !ad.is_active
                  ? "Inactive"
                  : ad.ends_at && new Date(ad.ends_at) <= now
                    ? "Expired"
                    : ad.starts_at && new Date(ad.starts_at) > now
                      ? "Scheduled"
                      : "Active";
                const blocker = adPushBlocker(ad, now);
                return (
                  <li key={ad.id} className="ads-list-row">
                    <img src={ad.image_url} alt="" className="ads-list-thumb" />
                    <div className="ads-list-info">
                      <strong>{ad.name}</strong>
                      <small>{ad.headline || adHost(ad.destination_url)}</small>
                      <small>
                        {ad.slots.length} placements
                        {adSchedule(ad.starts_at, ad.ends_at)
                          ? ` · ${adSchedule(ad.starts_at, ad.ends_at)}`
                          : ""}
                      </small>
                    </div>
                    <AdStatusBadge status={status} />
                    <div className="ads-list-actions">
                      {ad.is_active ? (
                        <Button
                          variant="secondary"
                          disabled={activeMut.isPending}
                          onClick={() => setConfirm({ kind: "stop", ad })}
                        >
                          Stop
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          className="ads-push"
                          disabled={activeMut.isPending || blocker !== null}
                          title={blocker ?? undefined}
                          onClick={() => setConfirm({ kind: "push", ad })}
                        >
                          Push now
                        </Button>
                      )}
                      <Button variant="secondary" onClick={() => openEditor(fromAd(ad))}>
                        Edit
                      </Button>
                      <Button
                        variant="secondary"
                        className="ads-remove"
                        aria-label={`Delete ${ad.name}`}
                        title={`Delete ${ad.name}`}
                        disabled={deleteMut.isPending}
                        onClick={() => setConfirm({ kind: "delete", ad })}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      ) : (
        <section id="campaigns-panel" role="tabpanel" aria-labelledby="campaigns-tab">
          <CampaignAdmin />
        </section>
      )}
      <AdsEditor
        open={editing}
        title={draft.id ? "Edit card" : "New card"}
        dirty={JSON.stringify(draft) !== JSON.stringify(initial)}
        busy={saveMut.isPending || uploading}
        onClose={closeEditor}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                if (JSON.stringify(draft) !== JSON.stringify(initial)) setCancelConfirm(true);
                else closeEditor();
              }}
              disabled={saveMut.isPending || uploading}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="ad-editor-form"
              loading={saveMut.isPending}
              disabled={uploading}
            >
              {draft.id ? "Save changes" : "Create card"}
            </Button>
          </>
        }
      >
        <form
          id="ad-editor-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            saveMut.mutate();
          }}
        >
          <AdDraftPreview image={draft.image_url} headline={draft.headline} cta={draft.cta_label} />
          <AdEditorSection title="Content">
            <div className="ads-editor-field">
              <Label htmlFor="ad-name">Internal name</Label>
              <Input
                id="ad-name"
                required
                value={draft.name}
                onChange={(e) => set("name", e.target.value)}
              />
            </div>
            <div className="ads-editor-field">
              <Label htmlFor="ad-headline">Headline (optional)</Label>
              <Input
                id="ad-headline"
                maxLength={90}
                value={draft.headline}
                onChange={(e) => set("headline", e.target.value)}
              />
            </div>
            <div className="ads-editor-field">
              <Label htmlFor="ad-dest">Destination link</Label>
              <Input
                id="ad-dest"
                type="url"
                required
                value={draft.destination_url}
                onChange={(e) => set("destination_url", e.target.value)}
              />
            </div>
            <div className="ads-editor-field">
              <Label htmlFor="ad-cta">Button text</Label>
              <Input
                id="ad-cta"
                required
                maxLength={30}
                value={draft.cta_label}
                onChange={(e) => set("cta_label", e.target.value)}
              />
            </div>
          </AdEditorSection>
          <AdEditorSection title="Image">
            <div className="ads-editor-field">
              <Label htmlFor="ad-image">Image</Label>
              <div className="ads-upload-row">
                <Input
                  id="ad-image"
                  type="url"
                  required
                  placeholder="https://…"
                  value={draft.image_url}
                  onChange={(e) => set("image_url", e.target.value)}
                />
                <Button asChild variant="secondary" className="ads-upload">
                  <label>
                    Upload
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      aria-label="Upload image"
                      disabled={uploading}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void upload(f);
                      }}
                    />
                  </label>
                </Button>
              </div>
            </div>
          </AdEditorSection>
          <AdEditorSection title="Schedule">
            <div className="ads-editor-grid">
              <div className="ads-editor-field">
                <Label htmlFor="ad-start">Starts (optional)</Label>
                <Input
                  id="ad-start"
                  type="datetime-local"
                  value={draft.starts_at}
                  onChange={(e) => set("starts_at", e.target.value)}
                />
              </div>
              <div className="ads-editor-field">
                <Label htmlFor="ad-end">Ends (optional)</Label>
                <Input
                  id="ad-end"
                  type="datetime-local"
                  value={draft.ends_at}
                  onChange={(e) => set("ends_at", e.target.value)}
                />
              </div>
            </div>
            <p className="ads-editor-hint">Your local time.</p>
          </AdEditorSection>
          <AdEditorSection title="Show on">
            <fieldset className="space-y-2">
              <legend className="sr-only">Show on</legend>
              <Button
                type="button"
                variant="link"
                onClick={() =>
                  set("slots", draft.slots.length === AD_SLOTS.length ? [] : [...AD_SLOTS])
                }
              >
                {draft.slots.length === AD_SLOTS.length ? "Clear all" : "Select all"}
              </Button>
              {AD_SLOTS.map((slot) => (
                <label key={slot} className="ads-placement">
                  <Checkbox
                    checked={draft.slots.includes(slot)}
                    onCheckedChange={(c) =>
                      set(
                        "slots",
                        c ? [...draft.slots, slot] : draft.slots.filter((s) => s !== slot),
                      )
                    }
                  />
                  {AD_SLOT_LABELS[slot]}
                </label>
              ))}
            </fieldset>
          </AdEditorSection>
          <AdEditorSection title="Visibility">
            <label className="ads-active">
              <span>Active</span>
              <Switch checked={draft.is_active} onCheckedChange={(v) => set("is_active", v)} />
            </label>
          </AdEditorSection>
        </form>
      </AdsEditor>
      <ConfirmDialog
        open={cancelConfirm}
        onOpenChange={setCancelConfirm}
        title="Discard your changes?"
        description="You have unsaved changes in this form."
        confirmLabel="Discard"
        tone="destructive"
        onConfirm={closeEditor}
      />
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => {
          if (!o) setConfirm(null);
        }}
        title={
          confirm?.kind === "delete"
            ? "Delete this card?"
            : confirm?.kind === "push"
              ? "Push this live now?"
              : "Stop this card?"
        }
        description={
          confirm?.kind === "delete"
            ? `“${confirm.ad.name}” will be permanently deleted.`
            : `“${confirm?.ad.name ?? ""}” will ${confirm?.kind === "push" ? "start" : "stop"} showing on its selected public pages.`
        }
        confirmLabel={
          confirm?.kind === "delete" ? "Delete" : confirm?.kind === "push" ? "Push now" : "Stop"
        }
        tone={confirm?.kind === "delete" ? "destructive" : "default"}
        closeOnConfirm={false}
        busy={activeMut.isPending || deleteMut.isPending}
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.kind === "delete") deleteMut.mutate(confirm.ad.id);
          else activeMut.mutate({ id: confirm.ad.id, active: confirm.kind === "push" });
        }}
      />
    </main>
  );
}
