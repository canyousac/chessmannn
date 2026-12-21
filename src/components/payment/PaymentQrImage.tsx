import { useEffect, useState } from "react";
import { Download, Expand } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

function downloadObjectUrl(objectUrl: string, fileName: string): void {
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

/** Shared QR viewer and download for both participant payment layouts. */
export function PaymentQrImage({
  qrUrl,
  alt,
  reference,
  amount,
  caption,
  mobile = false,
}: {
  qrUrl: string;
  alt: string;
  reference: string;
  amount: string;
  caption: string;
  mobile?: boolean;
}) {
  const [fullscreen, setFullscreen] = useState(false);
  const [prefetchedUrl, setPrefetchedUrl] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    setPrefetchedUrl(null);
    fetch(qrUrl)
      .then((response) => {
        if (!response.ok) throw new Error("Could not load QR image");
        return response.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setPrefetchedUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [qrUrl]);

  async function downloadQr() {
    const fileName = `payment-qr-${reference}.png`;
    if (prefetchedUrl) {
      downloadObjectUrl(prefetchedUrl, fileName);
      return;
    }
    try {
      const response = await fetch(qrUrl);
      if (!response.ok) throw new Error("Could not load QR image");
      const objectUrl = URL.createObjectURL(await response.blob());
      downloadObjectUrl(objectUrl, fileName);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch {
      window.open(qrUrl, "_blank", "noopener,noreferrer");
    }
  }

  return (
    <>
      <figure className="m-0">
        <div
          className={
            mobile
              ? "rm-qr-wrap"
              : "bg-card border-border relative w-full overflow-hidden rounded-xl border p-3"
          }
        >
          {!mobile ? (
            <div className="absolute top-2 right-2 z-10 flex gap-1.5">
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="size-8 rounded-full shadow-sm"
                aria-label="Download QR code"
                onClick={() => void downloadQr()}
              >
                <Download aria-hidden="true" className="size-4" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="size-8 rounded-full shadow-sm"
                aria-label="Open QR code full screen"
                onClick={() => setFullscreen(true)}
              >
                <Expand aria-hidden="true" className="size-4" />
              </Button>
            </div>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            aria-label="Open QR code full screen"
            className="h-auto w-full cursor-zoom-in p-0 hover:bg-transparent"
            onClick={() => setFullscreen(true)}
          >
            <img
              src={qrUrl}
              alt={alt}
              className="mx-auto aspect-square w-full max-w-[15rem] object-contain"
            />
          </Button>
        </div>
        {mobile ? (
          <Button
            type="button"
            variant="outline"
            className="mb-3 min-h-11 w-full"
            aria-label="Download QR code"
            onClick={() => void downloadQr()}
          >
            <Download aria-hidden="true" className="size-4" />
            Download QR code
          </Button>
        ) : null}
      </figure>
      <Dialog open={fullscreen} onOpenChange={setFullscreen}>
        <DialogContent
          className="max-h-[90dvh] max-w-[95vw] sm:max-w-lg"
          aria-describedby={undefined}
        >
          <DialogHeader>
            <DialogTitle>Scan to pay {amount}</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto">
            <img
              src={qrUrl}
              alt={alt}
              className="mx-auto aspect-square w-full max-w-sm object-contain"
            />
            <p className="text-muted-foreground mt-3 text-center type-caption-1">{caption}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full shrink-0"
            aria-label="Download QR code"
            onClick={() => void downloadQr()}
          >
            <Download aria-hidden="true" className="size-4" />
            Download QR code
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
