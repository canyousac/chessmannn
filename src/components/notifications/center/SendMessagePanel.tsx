// Notification Center — "Send Message" tab.
//
// Organizers compose a bulk WhatsApp campaign: upload a recipient list, write a
// message, attach the banner (required by the approved template), preview it
// and send.
//
// Sending is NOT done here: the browser never talks to Meta. The banner goes to
// the existing public `event-banners` bucket and the recipients are handed, in
// batches, to the `sendWhatsAppCampaignBatch` server function, which publishes
// each message through the same notification pipeline (outbox + delivery log +
// Notification Center history) used by every other WhatsApp notification.

import {
  AlertTriangle,
  CheckCircle2,
  CopyX,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  MessageSquare,
  Send,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { toastError } from "@/lib/errors/toast";
import { useEffect, useMemo, useRef, useState } from "react";
import readXlsxFile from "read-excel-file/browser";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { CenterPill } from "@/components/registration/center/CenterShell";
import { useOrganization } from "@/hooks/useOrganization";
import { supabase } from "@/integrations/supabase/client";
import {
  formatCampaignPhoneForDisplay,
  normalizeCampaignPhoneNumber,
} from "@/lib/notifications/whatsapp/phone";
import { cn } from "@/lib/utils";
import { sendWhatsAppCampaignBatch } from "@/services/notifications/whatsappCampaign.functions";
import {
  screenCampaignRecipients,
  type ExcludedRecipient,
} from "@/services/notifications/whatsappCampaignScreen.functions";
import {
  CAMPAIGN_BATCH_SIZE,
  CAMPAIGN_MESSAGE_MAX,
} from "@/services/notifications/whatsappCampaign.schema";

/** The approved Meta template behind this feature (IMAGE header + {{1}}). */
const TEMPLATE_NAME = "chessmanager_custom_message_banner";
/** Existing public bucket, already organization-scoped by its storage policies. */
const BANNER_BUCKET = "event-banners";
const BANNER_MAX_BYTES = 3 * 1024 * 1024;

const SAMPLE_CSV = "Phone Number\n+919876543210\n+919812345678\n+919998887766\n";

const MESSAGE_PLACEHOLDER = `Write your WhatsApp message...

Hello everyone!
Visal Chess Academy is conducting a chess tournament on September 15.
Registrations are now open!
Register here: https://chessmanager.in/
Thank you`;

/** An accepted recipient: the uploaded text plus the number sent to Meta. */
interface ValidRecipient {
  raw: string;
  phone: string;
}

interface RecipientFile {
  name: string;
  size: number;
  total: number;
  /** Eligible recipients only — opted-out numbers are removed after screening. */
  valid: ValidRecipient[];
  invalid: string[];
  duplicates: string[];
  /** Numbers removed because this organization has an opt-out on record. */
  optedOut: ExcludedRecipient[];
  error?: string;
}

/** Shared validation for CSV and spreadsheet rows: normalize, drop invalid, de-duplicate. */
function buildRecipients(name: string, size: number, rows: string[]): RecipientFile {
  const seen = new Set<string>();
  const valid: ValidRecipient[] = [];
  const invalid: string[] = [];
  const duplicates: string[] = [];

  for (const row of rows) {
    const raw = row.trim().replace(/^"|"$/g, "");
    if (!raw) continue;
    // Same normalization the server re-applies authoritatively before sending.
    const phone = normalizeCampaignPhoneNumber(raw);
    if (!phone) {
      invalid.push(raw);
      continue;
    }
    // De-duplication happens AFTER normalization, so "9391993975" and
    // "+91 9391993975" are one recipient.
    if (seen.has(phone)) {
      duplicates.push(raw);
      continue;
    }
    seen.add(phone);
    valid.push({ raw, phone });
  }

  return {
    name,
    size,
    total: rows.length,
    valid,
    invalid,
    duplicates,
    optedOut: [],
    ...(rows.length === 0 ? { error: "empty" } : {}),
  };
}

function parseCsv(name: string, size: number, text: string): RecipientFile {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      name,
      size,
      total: 0,
      valid: [],
      invalid: [],
      duplicates: [],
      optedOut: [],
      error: "empty",
    };
  }

  const header = lines[0].split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));
  const phoneIndex = header.findIndex((cell) => /phone/i.test(cell));
  if (phoneIndex === -1) {
    return {
      name,
      size,
      total: 0,
      valid: [],
      invalid: [],
      duplicates: [],
      optedOut: [],
      error: "no-column",
    };
  }

  return buildRecipients(
    name,
    size,
    lines.slice(1).map((row) => row.split(",")[phoneIndex] ?? ""),
  );
}

/** Real XLSX/XLS parsing — the same Phone Number column contract as the CSV. */
async function parseWorkbook(file: File): Promise<RecipientFile> {
  const rows = (await readXlsxFile(file)) as unknown as unknown[][];
  const cells = rows.filter((row) => Array.isArray(row) && row.length > 0);
  if (cells.length === 0) {
    return {
      name: file.name,
      size: file.size,
      total: 0,
      valid: [],
      invalid: [],
      duplicates: [],
      optedOut: [],
      error: "empty",
    };
  }

  const header = cells[0].map((cell) => String(cell ?? "").trim());
  const phoneIndex = header.findIndex((cell) => /phone/i.test(cell));
  if (phoneIndex === -1) {
    return {
      name: file.name,
      size: file.size,
      total: 0,
      valid: [],
      invalid: [],
      duplicates: [],
      optedOut: [],
      error: "no-column",
    };
  }

  return buildRecipients(
    file.name,
    file.size,
    cells.slice(1).map((row) => String(row[phoneIndex] ?? "").trim()),
  );
}

const nf = new Intl.NumberFormat("en-US");

interface SendReport {
  total: number;
  sent: number;
  failed: number;
  errors: string[];
}

export function SendMessagePanel() {
  const { organization } = useOrganization();
  const [recipients, setRecipients] = useState<RecipientFile | null>(null);
  const [message, setMessage] = useState("");
  const [banner, setBanner] = useState<{ url: string; name: string; file: File } | null>(null);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState(0);
  const [report, setReport] = useState<SendReport | null>(null);
  const [screening, setScreening] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [showContacts, setShowContacts] = useState(false);
  const [showSendDialog, setShowSendDialog] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (banner) URL.revokeObjectURL(banner.url);
    };
  }, [banner]);

  /**
   * Parse, then screen. The server decides which numbers are eligible: opted-out
   * contacts are removed here so they never enter the campaign recipient list.
   */
  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    let parsed: RecipientFile;
    if (lower.endsWith(".csv")) {
      parsed = parseCsv(file.name, file.size, await file.text());
    } else {
      try {
        parsed = await parseWorkbook(file);
      } catch {
        parsed = {
          name: file.name,
          size: file.size,
          total: 0,
          valid: [],
          invalid: [],
          duplicates: [],
          optedOut: [],
          error: "unreadable",
        };
      }
    }

    setRecipients(parsed);
    if (parsed.error || parsed.valid.length === 0) return;

    setScreening(true);
    try {
      const screen = await screenCampaignRecipients({
        data: { recipients: parsed.valid.map((entry) => entry.phone) },
      });
      const eligible = new Set(screen.eligible);
      setRecipients({
        ...parsed,
        valid: parsed.valid.filter((entry) => eligible.has(entry.phone)),
        optedOut: screen.excluded,
      });
    } catch (error) {
      toastError(error, "Opted-out numbers could not be checked. Please try uploading again.");
      setRecipients({ ...parsed, valid: [], optedOut: [] });
    } finally {
      setScreening(false);
    }
  };

  const handleBanner = (file: File | undefined) => {
    if (!file) return;
    if (file.size > BANNER_MAX_BYTES) {
      toast.error("Banner must be under 3MB");
      return;
    }
    setBanner((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return { url: URL.createObjectURL(file), name: file.name, file };
    });
  };

  const downloadSample = () => {
    const blob = new Blob([SAMPLE_CSV], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "whatsapp-recipients-sample.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  // Eligible recipients only: opted-out numbers were removed at import.
  const validCount = recipients?.valid.length ?? 0;
  const excludedCount = recipients?.optedOut.length ?? 0;
  const allOptedOut = validCount === 0 && excludedCount > 0;
  // The approved template has an IMAGE header, so a banner is mandatory.
  const canSend =
    validCount > 0 &&
    message.trim().length > 0 &&
    message.trim().length <= CAMPAIGN_MESSAGE_MAX &&
    banner !== null &&
    !sending &&
    !screening;

  const blockingReason = useMemo(() => {
    if (screening) return "Checking your list for opted-out numbers…";
    if (allOptedOut) return "All imported numbers have opted out and cannot receive this campaign.";
    if (validCount === 0)
      return "Upload a recipient list with at least one valid number to continue.";
    if (message.trim().length === 0) return "Write a message to continue.";
    if (message.trim().length > CAMPAIGN_MESSAGE_MAX)
      return `Your message is too long — WhatsApp allows ${nf.format(CAMPAIGN_MESSAGE_MAX)} characters.`;
    if (!banner) return "Please upload a banner image to send this WhatsApp message.";
    return null;
  }, [screening, allOptedOut, validCount, message, banner]);

  /** Uploads the banner once, then hands the recipients to the server in batches. */
  const runCampaign = async () => {
    if (!recipients || !banner) return;
    if (!organization) {
      toast.error("No organization found for your account.");
      return;
    }

    setSending(true);
    setProgress(0);
    setReport(null);
    const campaignId = crypto.randomUUID();

    try {
      const extension = banner.file.name.split(".").pop()?.toLowerCase() ?? "jpg";
      const path = `${organization.id}/campaigns/${campaignId}.${extension}`;
      const upload = await supabase.storage
        .from(BANNER_BUCKET)
        .upload(path, banner.file, { upsert: true, contentType: banner.file.type });
      if (upload.error) throw new Error(upload.error.message);
      const bannerUrl = supabase.storage.from(BANNER_BUCKET).getPublicUrl(path).data.publicUrl;

      const all = recipients.valid.map((entry) => entry.phone);
      const batches: string[][] = [];
      for (let index = 0; index < all.length; index += CAMPAIGN_BATCH_SIZE) {
        batches.push(all.slice(index, index + CAMPAIGN_BATCH_SIZE));
      }

      let sent = 0;
      let failed = 0;
      const errors: string[] = [];

      for (const batch of batches) {
        try {
          const result = await sendWhatsAppCampaignBatch({
            data: {
              campaignId,
              campaignName: `WhatsApp campaign ${new Date().toLocaleString()}`,
              message: message.trim(),
              bannerUrl,
              recipients: batch,
              totalRecipients: all.length,
            },
          });
          sent += result.sent;
          failed += result.failed;
          for (const entry of result.results) {
            if (entry.status !== "sent" && entry.error && errors.length < 5) {
              errors.push(`${entry.phone}: ${entry.error}`);
            }
          }
        } catch (error) {
          failed += batch.length;
          if (errors.length < 5) {
            errors.push(error instanceof Error ? error.message : "Batch failed.");
          }
        }
        setProgress((current) => current + batch.length);
      }

      setReport({ total: all.length, sent, failed, errors });
      if (sent > 0) {
        toast.success(`Sent ${nf.format(sent)} of ${nf.format(all.length)} WhatsApp messages.`);
      } else {
        toast.error("No messages could be sent. See the details below.");
      }
    } catch (error) {
      toastError(error, "The campaign could not be sent.");
    } finally {
      setSending(false);
    }
  };

  const fileError = useMemo(() => {
    if (!recipients?.error) return null;
    if (recipients.error === "empty")
      return "This file has no rows. Add at least one phone number.";
    if (recipients.error === "unreadable")
      return "This file could not be read. Upload a valid XLSX, XLS or CSV file.";
    return 'No "Phone Number" column found. Add a Phone Number column and upload again.';
  }, [recipients]);

  return (
    <div className="space-y-5">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold">Send WhatsApp Message</h2>
        <p className="mt-1 type-footnote text-text-secondary">
          Reach your contacts with a personalized WhatsApp message.
        </p>
        <ol className="mt-3 flex flex-wrap items-center gap-2 type-caption-1 text-text-muted">
          <StepPill index={1} label="Recipients" done={validCount > 0} />
          <StepPill index={2} label="Message" done={message.trim().length > 0} />
          <StepPill index={3} label="Preview" done={canSend} />
        </ol>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          {/* 1. Recipients */}
          <Card>
            <CardHeader>
              <CardTitle className="type-callout">Recipients</CardTitle>
              <CardDescription>
                Upload an Excel or CSV file containing the WhatsApp numbers you want to contact.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {recipients ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-hairline bg-surface-2 p-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <FileSpreadsheet className="size-5 shrink-0 text-text-accent" aria-hidden />
                      <div className="min-w-0">
                        <p className="truncate type-subheadline font-medium">{recipients.name}</p>
                        <p className="type-caption-1 text-text-muted">
                          {(recipients.size / 1024).toFixed(1)} KB
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="shrink-0"
                      onClick={() => setRecipients(null)}
                    >
                      <Trash2 className="mr-1.5 size-4" aria-hidden />
                      Remove
                    </Button>
                  </div>

                  {fileError ? (
                    <p className="flex items-start gap-2 type-footnote text-text-danger">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                      {fileError}
                    </p>
                  ) : (
                    <>
                      <div className="grid gap-2 sm:grid-cols-4">
                        <Stat label="Total rows" value={recipients.total} />
                        <Stat label="Eligible numbers" value={validCount} tone="success" />
                        <Stat
                          label="Invalid numbers"
                          value={recipients.invalid.length}
                          tone="danger"
                        />
                        <Stat
                          label="Duplicate numbers"
                          value={recipients.duplicates.length}
                          tone="warning"
                        />
                      </div>
                      {screening ? (
                        <p className="type-footnote text-text-muted">
                          Checking for opted-out numbers…
                        </p>
                      ) : null}
                      {excludedCount > 0 ? (
                        <details className="rounded-lg border border-hairline bg-surface-2 p-3">
                          <summary className="cursor-pointer type-footnote text-text-warning">
                            {nf.format(excludedCount)} opted-out{" "}
                            {excludedCount === 1 ? "number" : "numbers"} excluded
                          </summary>
                          <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto type-caption-1">
                            {recipients.optedOut.map((entry) => (
                              <li
                                key={entry.phone}
                                className="flex items-center justify-between gap-3"
                              >
                                <span className="tabular-nums">
                                  {formatCampaignPhoneForDisplay(entry.phone)}
                                </span>
                                <span className="text-text-muted">{entry.reason}</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : null}
                      {allOptedOut ? (
                        <p className="flex items-start gap-2 type-footnote text-text-danger">
                          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                          All imported numbers have opted out and cannot receive this campaign.
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-3 type-footnote text-text-secondary">
                        <Button variant="outline" size="sm" onClick={() => setShowContacts(true)}>
                          <Users className="mr-1.5 size-4" aria-hidden />
                          View contacts
                        </Button>
                        {recipients.invalid.length > 0 ? (
                          <span className="flex items-center gap-1.5 text-text-warning">
                            <AlertTriangle className="size-4" aria-hidden />
                            {nf.format(recipients.invalid.length)} invalid numbers will be excluded.
                          </span>
                        ) : null}
                        {recipients.duplicates.length > 0 ? (
                          <span className="flex items-center gap-1.5 text-text-muted">
                            <CopyX className="size-4" aria-hidden />
                            {nf.format(recipients.duplicates.length)} duplicates removed.
                          </span>
                        ) : null}
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    void handleFile(event.dataTransfer.files?.[0]);
                  }}
                  className={cn(
                    "flex flex-col items-center justify-center rounded-lg border border-dashed border-hairline px-6 py-10 text-center transition-colors",
                    dragging && "border-text-accent bg-bg-accent/40",
                  )}
                >
                  <Upload className="size-6 text-text-muted" aria-hidden />
                  <p className="mt-3 type-subheadline font-medium">Upload recipient list</p>
                  <p className="mt-1 type-footnote text-text-secondary">
                    Drag &amp; drop your Excel file here, or browse
                  </p>
                  <p className="mt-1 type-caption-1 text-text-muted">
                    Supported formats: XLSX, XLS, CSV
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                      Browse files
                    </Button>
                    <Button size="sm" variant="ghost" onClick={downloadSample}>
                      <Download className="mr-1.5 size-4" aria-hidden />
                      Download sample Excel
                    </Button>
                  </div>
                  <p className="mt-3 type-caption-1 text-text-muted">
                    Only a <span className="font-medium">Phone Number</span> column is required.
                    Numbers do not need to be existing ChessManager players.
                  </p>
                </div>
              )}
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(event) => {
                  void handleFile(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </CardContent>
          </Card>

          {/* 2. Message */}
          <Card>
            <CardHeader>
              <CardTitle className="type-callout">Message</CardTitle>
              <CardDescription>
                Write the message you want to send to your recipients.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="campaign-message" className="sr-only">
                  WhatsApp message
                </Label>
                <Textarea
                  id="campaign-message"
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  placeholder={MESSAGE_PLACEHOLDER}
                  rows={10}
                  className="min-h-44 resize-y"
                />
                <div className="flex items-center justify-between type-caption-1 text-text-muted">
                  <span>Line breaks are preserved in the delivered message.</span>
                  <span className="tabular-nums">{nf.format(message.length)} characters</span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="type-subheadline font-medium">Banner</p>
                  <CenterPill tone="warning">Required</CenterPill>
                </div>
                <p className="type-footnote text-text-secondary">
                  The approved WhatsApp template has an image header, so every campaign needs a
                  banner.
                </p>
                {banner ? (
                  <div className="space-y-2">
                    <img
                      src={banner.url}
                      alt="Campaign banner preview"
                      className="max-h-56 w-full rounded-lg border border-hairline object-cover"
                    />
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                      <p className="truncate type-caption-1 text-text-muted">{banner.name}</p>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="shrink-0"
                        onClick={() => {
                          URL.revokeObjectURL(banner.url);
                          setBanner(null);
                        }}
                      >
                        <Trash2 className="mr-1.5 size-4" aria-hidden />
                        Remove banner
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <Button variant="outline" size="sm" onClick={() => bannerRef.current?.click()}>
                      <ImageIcon className="mr-1.5 size-4" aria-hidden />+ Upload banner
                    </Button>
                    <span className="type-caption-1 text-text-muted">
                      JPG, JPEG or PNG — landscape around 1200×628 works best. Required by the
                      approved WhatsApp template.
                    </span>
                  </div>
                )}
                <input
                  ref={bannerRef}
                  type="file"
                  accept="image/jpeg,image/jpg,image/png"
                  className="hidden"
                  onChange={(event) => {
                    handleBanner(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
              </div>
            </CardContent>
          </Card>

          {/* Campaign summary */}
          <Card>
            <CardHeader>
              <CardTitle className="type-callout">Campaign summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <SummaryRow
                icon={Users}
                label="Recipients"
                value={`${nf.format(validCount)} valid numbers`}
              />
              <SummaryRow
                icon={MessageSquare}
                label="Message"
                value={message.trim() ? "Custom WhatsApp message" : "Not written yet"}
              />
              <SummaryRow
                icon={ImageIcon}
                label="Banner"
                value={banner ? "Uploaded" : "Required — not uploaded"}
              />
              <SummaryRow icon={MessageSquare} label="WhatsApp template" value={TEMPLATE_NAME} />
              <SummaryRow icon={Send} label="Eligible recipients" value={nf.format(validCount)} />
              <div className="pt-1">
                <Button
                  className="w-full sm:w-auto"
                  disabled={!canSend}
                  onClick={() => setShowSendDialog(true)}
                >
                  <Send className="mr-1.5 size-4" aria-hidden />
                  {validCount > 0
                    ? `Send to ${nf.format(validCount)} recipients`
                    : "Send WhatsApp Message"}
                </Button>
                {blockingReason ? (
                  <p className="mt-2 type-caption-1 text-text-muted">{blockingReason}</p>
                ) : null}
                {sending ? (
                  <p className="mt-2 type-caption-1 text-text-muted">
                    Sending… {nf.format(progress)} of {nf.format(validCount)} processed.
                  </p>
                ) : null}
                {report ? (
                  <div className="mt-3 space-y-1 rounded-lg border border-hairline bg-surface-2 p-3 type-caption-1">
                    <p className="font-medium">
                      Sent {nf.format(report.sent)} · Failed {nf.format(report.failed)} of{" "}
                      {nf.format(report.total)}
                    </p>
                    {report.errors.map((entry) => (
                      <p key={entry} className="text-text-danger">
                        {entry}
                      </p>
                    ))}
                    <p className="text-text-muted">
                      Every message is recorded in Notifications → History.
                    </p>
                  </div>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* 3. Preview */}
        <div className="min-w-0">
          <div className="lg:sticky lg:top-4">
            <Card>
              <CardHeader>
                <CardTitle className="type-callout">WhatsApp Preview</CardTitle>
                <CardDescription>Sample recipient · +91 98765 43210</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="rounded-lg bg-surface-2 p-3">
                  <div className="ml-auto max-w-[92%] rounded-lg rounded-tr-sm bg-bg-success p-2 shadow-sm">
                    {banner ? (
                      <img
                        src={banner.url}
                        alt="Banner in WhatsApp preview"
                        className="mb-2 w-full rounded-md object-cover"
                      />
                    ) : null}
                    <p className="type-footnote whitespace-pre-wrap break-words text-text-success">
                      {`Hello!\n\n${
                        message.trim()
                          ? message
                          : "Your message preview will appear here as you type."
                      }\n\nThank you`}
                    </p>
                    <p className="mt-1 text-right type-caption-2 text-text-success/70">
                      {new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>

      <Dialog open={showContacts} onOpenChange={setShowContacts}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Contacts</DialogTitle>
            <DialogDescription>
              {nf.format(validCount)} valid numbers will receive this campaign.
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-80 rounded-md border border-hairline">
            <ul className="divide-y divide-hairline type-footnote">
              {(recipients?.valid ?? []).slice(0, 200).map((entry, index) => (
                <li key={`${entry.phone}-${index}`} className="flex items-center gap-2 px-3 py-2">
                  <CheckCircle2 className="size-4 shrink-0 text-text-success" aria-hidden />
                  <span className="tabular-nums text-text-muted">{entry.raw}</span>
                  <span aria-hidden>&rarr;</span>
                  <span className="tabular-nums font-medium">
                    {formatCampaignPhoneForDisplay(entry.phone)}
                  </span>
                </li>
              ))}
            </ul>
          </ScrollArea>
          {validCount > 200 ? (
            <p className="type-caption-1 text-text-muted">
              Showing the first 200 of {nf.format(validCount)} numbers.
            </p>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={showSendDialog} onOpenChange={setShowSendDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Send this WhatsApp campaign?</DialogTitle>
            <DialogDescription>
              {nf.format(validCount)} valid numbers will receive the template{" "}
              <span className="font-medium">{TEMPLATE_NAME}</span> with your banner and message.
              Messages are sent in batches of {CAMPAIGN_BATCH_SIZE} and appear in Notifications →
              History. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowSendDialog(false)} disabled={sending}>
              Cancel
            </Button>
            <Button
              disabled={sending || !canSend}
              onClick={() => {
                setShowSendDialog(false);
                void runCampaign();
              }}
            >
              <Send className="mr-1.5 size-4" aria-hidden />
              Send now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StepPill({ index, label, done }: { index: number; label: string; done: boolean }) {
  return (
    <li>
      <CenterPill tone={done ? "success" : "neutral"}>
        <span className="tabular-nums">{index}.</span>
        {label}
      </CenterPill>
    </li>
  );
}

function Stat({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: number;
  tone?: "neutral" | "success" | "danger" | "warning";
}) {
  const toneClass =
    tone === "success"
      ? "text-text-success"
      : tone === "danger"
        ? "text-text-danger"
        : tone === "warning"
          ? "text-text-warning"
          : "text-foreground";
  return (
    <div className="rounded-lg border border-hairline bg-surface-2 px-3 py-2">
      <p className="type-caption-1 text-text-muted">{label}</p>
      <p className={cn("text-lg font-semibold tabular-nums", toneClass)}>{nf.format(value)}</p>
    </div>
  );
}

function SummaryRow({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Users;
  label: string;
  value: string;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 type-footnote">
      <span className="flex min-w-0 items-center gap-2 text-text-secondary">
        <Icon className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{label}</span>
      </span>
      <span className="shrink-0 font-medium">{value}</span>
    </div>
  );
}
