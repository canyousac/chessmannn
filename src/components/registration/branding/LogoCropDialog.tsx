import { useRef, useState } from "react";
import ReactCrop, { type PercentCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { RotateCcw, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { qrCropPixels } from "@/lib/image/qr-crop";

const FULL_IMAGE: PercentCrop = { unit: "%", x: 0, y: 0, width: 100, height: 100 };

/** Lets the organizer pick any area of an uploaded logo before it is saved. */
export function LogoCropDialog({
  source,
  onClose,
  onApply,
}: {
  source: string;
  onClose: () => void;
  onApply: (file: File) => Promise<void>;
}) {
  const imageRef = useRef<HTMLImageElement>(null);
  const [crop, setCrop] = useState<PercentCrop>(FULL_IMAGE);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function apply() {
    const image = imageRef.current;
    if (!image || !ready) return;
    setBusy(true);
    setError(null);
    try {
      const area = qrCropPixels(crop, image.naturalWidth, image.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = area.width;
      canvas.height = area.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Image editing isn't available in this browser.");
      context.drawImage(
        image,
        area.x,
        area.y,
        area.width,
        area.height,
        0,
        0,
        area.width,
        area.height,
      );
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => (result ? resolve(result) : reject(new Error("Couldn't prepare the logo."))),
          "image/png",
        );
      });
      await onApply(new File([blob], "host-logo.png", { type: "image/png" }));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Couldn't adjust the logo. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        className="max-sm:bottom-0 max-sm:top-auto max-sm:left-0 max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>Crop host logo</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="flex justify-center">
            <ReactCrop
              crop={crop}
              onChange={(_, percent) => setCrop(percent)}
              minWidth={24}
              minHeight={24}
              disabled={busy}
            >
              <img
                ref={imageRef}
                src={source}
                alt="Logo selection"
                className="block max-h-[50dvh] max-w-full object-contain"
                onLoad={() => setReady(true)}
                onError={() => setError("Couldn't load the image. Please upload it again.")}
              />
            </ReactCrop>
          </div>
          {error ? (
            <p role="alert" className="mt-3 text-destructive type-caption-1">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => setCrop(FULL_IMAGE)}
          >
            <RotateCcw className="size-4" />
            Full image
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!ready || busy || crop.width <= 0 || crop.height <= 0}
            onClick={() => void apply()}
          >
            <Check className="size-4" />
            {busy ? "Uploading…" : "Use selected area"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
