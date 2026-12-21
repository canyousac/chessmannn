import { adHost } from "@/lib/ads/admin-presentation";
// Admin → Ads: full-page campaign section. Presentation + mutations only; the
// server re-checks the global admin role and every campaign rule.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { Trash2 } from "lucide-react";
import {
  AdsEditor,
  AdDraftPreview,
  AdEditorSection,
  AdsListHeader,
  AdsEmpty,
  AdStatusBadge,
} from "@/components/ads/AdsAdminUI";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { FullPageCampaignOverlay } from "@/components/ads/FullPageCampaign";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { CAMPAIGN_BROADCAST_EVENT, CAMPAIGN_BROADCAST_TOPIC } from "@/lib/ads/campaign-signal";
import {
  activationSource,
  campaignStatus,
  pushBlocker,
  type PromoCampaign,
} from "@/lib/ads/campaigns";
import {
  archiveCampaign,
  listAdminCampaigns,
  pushCampaign,
  saveCampaign,
  stopCampaign,
} from "@/services/ads/campaigns.functions";

interface Draft {
  id?: string;
  name: string;
  image_url: string;
  headline: string;
  body: string;
  cta_label: string;
  destination_url: string;
  starts_at: string;
  ends_at: string;
}

const EMPTY: Draft = {
  name: "",
  image_url: "",
  headline: "",
  body: "",
  cta_label: "Learn more",
  destination_url: "https://www.uber.com/",
  starts_at: "",
  ends_at: "",
};

/** ISO → value for <input type="datetime-local"> in the admin's local time. */
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const toIso = (local: string) => (local ? new Date(local).toISOString() : null);

type Confirm = { kind: "push" | "stop" | "archive"; c: PromoCampaign } | null;

export function CampaignAdmin() {
  const qc = useQueryClient();
  const list = useServerFn(listAdminCampaigns);
  const save = useServerFn(saveCampaign);
  const push = useServerFn(pushCampaign);
  const stop = useServerFn(stopCampaign);
  const archive = useServerFn(archiveCampaign);
  const campaigns = useQuery({
    queryKey: ["admin-campaigns"],
    queryFn: () => list(),
    retry: false,
  });
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState(false);
  const [editing, setEditing] = useState(false);
  const [initial, setInitial] = useState<Draft>(EMPTY);
  const openEditor = (d: Draft) => {
    document.getElementById("ads-editor-return")?.removeAttribute("id");
    document.activeElement?.setAttribute("id", "ads-editor-return");
    setDraft(d);
    setInitial(d);
    setEditing(true);
  };
  const closeEditor = () => {
    setEditing(false);
    setDraft(EMPTY);
  };
  const [confirm, setConfirm] = useState<Confirm>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["admin-campaigns"] });
    // Nudge open public pages to re-read (no campaign data in the message).
    void supabase
      .channel(CAMPAIGN_BROADCAST_TOPIC)
      .send({ type: "broadcast", event: CAMPAIGN_BROADCAST_EVENT, payload: {} })
      .catch(() => undefined);
  };
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const saveMut = useMutation({
    mutationFn: (mode: "draft" | "scheduled") =>
      save({
        data: {
          id: draft.id,
          name: draft.name,
          image_url: draft.image_url,
          headline: draft.headline,
          body: draft.body || null,
          cta_label: draft.cta_label,
          destination_url: draft.destination_url,
          starts_at: toIso(draft.starts_at),
          ends_at: toIso(draft.ends_at),
          mode,
        },
      }),
    onSuccess: () => {
      toast.success("Campaign saved");
      closeEditor();
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const actionMut = useMutation({
    mutationFn: ({ kind, c }: NonNullable<Confirm>) => {
      const fn = kind === "push" ? push : kind === "stop" ? stop : archive;
      return fn({ data: { id: c.id } });
    },
    onSuccess: (_r, v) => {
      toast.success(
        v.kind === "push"
          ? "Campaign is live"
          : v.kind === "stop"
            ? "Campaign stopped"
            : "Archived",
      );
      setConfirm(null);
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function upload(file: File) {
    setUploading(true);
    const path = `campaigns/${crypto.randomUUID()}-${file.name.replace(/[^a-z0-9.]+/gi, "-")}`;
    const { error } = await supabase.storage
      .from("promo-ads")
      .upload(path, file, { contentType: file.type });
    setUploading(false);
    if (error) return toast.error(error.message);
    set("image_url", supabase.storage.from("promo-ads").getPublicUrl(path).data.publicUrl);
  }

  const now = new Date();
  const visible = (campaigns.data ?? []).filter((c) => !c.archived_at);

  return (
    <section aria-label="Full-page campaigns">
      <div className="ads-list">
        <AdsListHeader title="Campaigns" label="New campaign" onAdd={() => openEditor(EMPTY)} />
        {campaigns.error ? (
          <p className="p-5 text-sm text-destructive" role="alert">
            {campaigns.error.message}
          </p>
        ) : campaigns.isPending ? (
          <p className="p-5 text-sm text-muted-foreground" role="status">
            Loading campaigns…
          </p>
        ) : null}

        <div>
          {campaigns.data && visible.length === 0 ? (
            <AdsEmpty
              title="No full-page campaigns yet"
              label="New campaign"
              onAdd={() => openEditor(EMPTY)}
            />
          ) : null}
          <ul>
            {visible.map((c) => {
              const status = campaignStatus(c, now);
              const source = activationSource(c);
              const live = status === "Active" || status === "Scheduled";
              return (
                <li key={c.id} className="ads-list-row">
                  <img src={c.image_url} alt="" className="ads-list-thumb" />
                  <div className="ads-list-info">
                    <strong>{c.name}</strong>
                    <small>{c.headline || adHost(c.destination_url)}</small>
                    <p className="text-xs text-muted-foreground">
                      {status}
                      {source && status !== "Expired" ? ` · ${source}` : ""}
                      {c.starts_at ? ` · from ${new Date(c.starts_at).toLocaleString()}` : ""}
                      {c.ends_at ? ` · until ${new Date(c.ends_at).toLocaleString()}` : ""}
                    </p>
                  </div>
                  <AdStatusBadge status={status} />
                  <div className="ads-list-actions">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        openEditor({
                          id: c.id,
                          name: c.name,
                          image_url: c.image_url,
                          headline: c.headline,
                          body: c.body ?? "",
                          cta_label: c.cta_label,
                          destination_url: c.destination_url,
                          starts_at: toLocal(c.starts_at),
                          ends_at: toLocal(c.ends_at),
                        })
                      }
                    >
                      Edit
                    </Button>
                    {live ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setConfirm({ kind: "stop", c })}
                      >
                        Stop
                      </Button>
                    ) : null}
                    {c.activation !== "pushed" || status === "Expired" ? (
                      <Button
                        size="sm"
                        disabled={pushBlocker(c, now) !== null}
                        title={pushBlocker(c, now) ?? undefined}
                        onClick={() => setConfirm({ kind: "push", c })}
                      >
                        Push now
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="secondary"
                      className="ads-remove"
                      aria-label={`Archive ${c.name}`}
                      title={`Archive ${c.name}`}
                      disabled={actionMut.isPending}
                      onClick={() => setConfirm({ kind: "archive", c })}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <AdsEditor
        open={editing}
        title={draft.id ? "Edit campaign" : "New campaign"}
        dirty={JSON.stringify(draft) !== JSON.stringify(initial)}
        busy={uploading || saveMut.isPending}
        onClose={closeEditor}
        footer={
          <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              disabled={!draft.image_url || !draft.headline}
              onClick={() => setPreview(true)}
            >
              Preview
            </Button>
            <Button
              type="submit"
              form="campaign-editor-form"
              variant="secondary"
              disabled={saveMut.isPending || uploading}
            >
              Save as draft
            </Button>
            <Button
              type="button"
              disabled={saveMut.isPending || uploading || !draft.starts_at}
              onClick={() => {
                const form = document.getElementById("campaign-editor-form");
                if (form instanceof HTMLFormElement && !form.reportValidity()) return;
                saveMut.mutate("scheduled");
              }}
            >
              Save &amp; schedule
            </Button>
          </div>
        }
      >
        <form
          id="campaign-editor-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            saveMut.mutate("draft");
          }}
        >
          <AdDraftPreview
            image={draft.image_url}
            headline={draft.headline}
            body={draft.body}
            cta={draft.cta_label}
          />
          <AdEditorSection title="Content">
            <div className="ads-editor-field">
              <Label htmlFor="fp-name">Internal name</Label>
              <Input
                id="fp-name"
                required
                maxLength={120}
                value={draft.name}
                onChange={(e) => set("name", e.target.value)}
              />
            </div>
            <div className="ads-editor-field">
              <Label htmlFor="fp-headline">Headline</Label>
              <Input
                id="fp-headline"
                required
                maxLength={90}
                value={draft.headline}
                onChange={(e) => set("headline", e.target.value)}
              />
            </div>
            <div className="ads-editor-field">
              <Label htmlFor="fp-body">Supporting text (optional)</Label>
              <Textarea
                id="fp-body"
                maxLength={280}
                value={draft.body}
                onChange={(e) => set("body", e.target.value)}
              />
            </div>
            <div className="ads-editor-field">
              <Label htmlFor="fp-dest">Destination link (https)</Label>
              <Input
                id="fp-dest"
                type="url"
                required
                pattern="https://.*"
                value={draft.destination_url}
                onChange={(e) => set("destination_url", e.target.value)}
              />
            </div>
            <div className="ads-editor-field">
              <Label htmlFor="fp-cta">Button text</Label>
              <Input
                id="fp-cta"
                required
                maxLength={30}
                value={draft.cta_label}
                onChange={(e) => set("cta_label", e.target.value)}
              />
            </div>
          </AdEditorSection>
          <AdEditorSection title="Image">
            <div className="ads-editor-field">
              <Label htmlFor="fp-image">Image</Label>
              <div className="ads-upload-row">
                <Input
                  id="fp-image"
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
                      aria-label="Upload campaign image"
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
                <Label htmlFor="fp-start">Starts (optional, your local time)</Label>
                <Input
                  id="fp-start"
                  type="datetime-local"
                  value={draft.starts_at}
                  onChange={(e) => set("starts_at", e.target.value)}
                />
              </div>
              <div className="ads-editor-field">
                <Label htmlFor="fp-end">Ends (optional)</Label>
                <Input
                  id="fp-end"
                  type="datetime-local"
                  value={draft.ends_at}
                  onChange={(e) => set("ends_at", e.target.value)}
                />
              </div>
            </div>
            <p className="ads-editor-hint">
              Your local time. Pushed campaigns still end at their end time, if one is set.
            </p>
          </AdEditorSection>
        </form>
      </AdsEditor>
      {preview ? (
        <FullPageCampaignOverlay
          open
          onClose={() => setPreview(false)}
          campaign={{
            id: "preview",
            image_url: draft.image_url,
            headline: draft.headline,
            body: draft.body || null,
            cta_label: draft.cta_label,
            destination_url: draft.destination_url,
            starts_at: null,
            ends_at: null,
            pushed_at: null,
            activation: "draft",
          }}
        />
      ) : null}

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={
          confirm?.kind === "push"
            ? "Push campaign live?"
            : confirm?.kind === "stop"
              ? "Stop campaign?"
              : "Archive campaign?"
        }
        description={
          confirm?.kind === "push"
            ? `"${confirm.c.name}" will appear right away on every public tournament page, once per visitor.`
            : confirm?.kind === "stop"
              ? `"${confirm.c.name}" will stop showing on public pages. Open pages close it.`
              : `"${confirm?.c.name ?? ""}" will stop showing and leave this list. Its data is kept.`
        }
        confirmLabel={
          confirm?.kind === "push" ? "Push campaign" : confirm?.kind === "stop" ? "Stop" : "Archive"
        }
        closeOnConfirm={false}
        busy={actionMut.isPending}
        onConfirm={() => confirm && actionMut.mutate(confirm)}
      />
    </section>
  );
}
