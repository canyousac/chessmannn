import { useState, type ReactNode } from "react";
import { ImageIcon, Megaphone, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";

export function AdsEditor({
  open,
  title,
  dirty,
  busy,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  dirty: boolean;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const [discard, setDiscard] = useState(false);
  const close = () => {
    if (busy) return;
    if (dirty) setDiscard(true);
    else onClose();
  };
  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <SheetContent
          className="ads-admin ads-editor"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById("ads-editor-return")?.focus();
          }}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            if (window.matchMedia("(max-width: 700px)").matches) event.preventDefault();
          }}
        >
          <header className="ads-editor-header">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription className="sr-only">Ad editor</SheetDescription>
            <Button variant="secondary" size="icon" aria-label="Close editor" onClick={close}>
              <X />
            </Button>
          </header>
          <div className="ads-editor-body">{children}</div>
          <footer className="ads-editor-footer">{footer}</footer>
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={discard}
        onOpenChange={setDiscard}
        title="Discard your changes?"
        description="You have unsaved changes in this form."
        confirmLabel="Discard"
        tone="destructive"
        onConfirm={() => {
          setDiscard(false);
          onClose();
        }}
      />
    </>
  );
}

export function AdEditorSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ads-editor-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

export function AdDraftPreview({
  image,
  headline,
  body,
  cta,
}: {
  image: string;
  headline: string;
  body?: string;
  cta: string;
}) {
  return (
    <AdEditorSection title="Preview">
      <div className="ads-draft-preview">
        <div className="ads-preview-image">
          {image ? <img src={image} alt="Ad creative preview" /> : <ImageIcon aria-hidden="true" />}
        </div>
        <div className="ads-preview-copy">
          <span className="ads-preview-tag">Sponsored</span>
          <strong>{headline || "Your headline"}</strong>
          {body ? <p>{body}</p> : null}
          <span className="ads-preview-cta">{cta || "Learn more"}</span>
        </div>
      </div>
    </AdEditorSection>
  );
}

export function AdsListHeader({
  title,
  label,
  onAdd,
}: {
  title: string;
  label: string;
  onAdd: () => void;
}) {
  return (
    <header className="ads-list-header">
      <h2>{title}</h2>
      <Button onClick={onAdd}>
        <Plus />
        {label}
      </Button>
    </header>
  );
}

export function AdsEmpty({
  title,
  label,
  onAdd,
}: {
  title: string;
  label: string;
  onAdd: () => void;
}) {
  return (
    <div className="ads-empty">
      <span>
        <Megaphone />
      </span>
      <h3>{title}</h3>
      <Button onClick={onAdd}>
        <Plus />
        {label}
      </Button>
    </div>
  );
}

export function AdStatusBadge({ status }: { status: string }) {
  const tone =
    status === "Active"
      ? "ok"
      : status === "Scheduled"
        ? "scheduled"
        : status === "Expired"
          ? "ended"
          : "off";
  return (
    <span className={`ads-status ads-status-${tone}`}>
      {status === "Expired" ? "Ended" : status}
    </span>
  );
}
