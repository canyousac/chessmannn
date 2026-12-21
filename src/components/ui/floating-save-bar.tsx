import { Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import "@/styles/event-players.css";
import "./floating-save-bar.css";

interface FloatingSaveBarProps {
  label?: string;
  saveLabel?: string;
  saveTitle?: string;
  discardLabel?: string;
  onDiscard: () => void;
  onSave?: () => void;
  saving?: boolean;
  saveDisabled?: boolean;
  discardDisabled?: boolean;
  saveShortcut?: boolean;
  ariaLabel?: string;
}

export function FloatingSaveBar({
  label = "Unsaved changes",
  saveLabel = "Save changes",
  saveTitle,
  discardLabel = "Discard changes",
  onDiscard,
  onSave,
  saving = false,
  saveDisabled = false,
  discardDisabled = false,
  saveShortcut = true,
  ariaLabel = "Save actions",
}: FloatingSaveBarProps) {
  return (
    <div className="event-players-reference floating-save-scope">
      <div className="ep-selection-bar floating-save-bar" role="region" aria-label={ariaLabel}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="ep-selection-clear"
          aria-label={discardLabel}
          title={discardLabel}
          disabled={discardDisabled}
          onClick={onDiscard}
        >
          <X aria-hidden="true" />
        </Button>
        <div className="ep-selection-count" aria-live="polite">
          <b>{label}</b>
        </div>
        <span className="ep-selection-separator" aria-hidden="true" />
        <Button
          type={onSave ? "button" : "submit"}
          variant="ghost"
          className="ep-selection-action floating-save-button"
          aria-label={saveLabel}
          title={saveTitle ?? saveLabel}
          onClick={onSave}
          loading={saving}
          disabled={saving || saveDisabled}
          data-save-shortcut={saveShortcut || undefined}
        >
          <Save aria-hidden="true" />
          <span className="floating-save-label">{saving ? "Saving…" : saveLabel}</span>
        </Button>
      </div>
    </div>
  );
}
