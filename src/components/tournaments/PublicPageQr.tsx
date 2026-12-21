// Public page QR: reuses the same TicketQr generator as tickets and status
// pages. Two triggers: "thumbnail" (inline preview) and "fold" (the folded
// top-right corner of ShareCard). Both open a larger view — dialog on
// desktop, bottom drawer on mobile — with a PNG download.

import { useRef, useState } from "react";
import { Download, QrCode } from "lucide-react";
import { toast } from "sonner";

import { TicketQr } from "@/components/ticket/TicketQr";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useIsMobile } from "@/hooks/use-mobile";

const HATCH = "repeating-linear-gradient(135deg, var(--border) 0 1px, transparent 1px 5px)";

interface Props {
  url: string;
  entity: "tournament" | "event" | "registration form" | "feedback form";
  fileName: string;
  /** "fold" renders the folded-corner trigger used by ShareCard. */
  variant?: "thumbnail" | "fold" | "panel";
}

async function downloadSvgAsPng(svg: SVGSVGElement, fileName: string) {
  const size = 1024;
  const pad = 64;
  const xml = new XMLSerializer().serializeToString(svg);
  const img = new Image();
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("load"));
    img.src = src;
  });
  const canvas = document.createElement("canvas");
  canvas.width = size + pad * 2;
  canvas.height = size + pad * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, pad, pad, size, size);
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `${fileName}-qr.png`;
  a.click();
}

export function PublicPageQr({ url, entity, fileName, variant = "thumbnail" }: Props) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const bigRef = useRef<HTMLDivElement>(null);

  const download = async () => {
    const svg = bigRef.current?.querySelector("svg");
    if (!svg) return;
    try {
      await downloadSvgAsPng(svg, fileName);
    } catch {
      toast.error("We couldn't download the QR code. Please try again.");
    }
  };

  const title =
    entity === "registration form"
      ? "Registration QR code"
      : entity === "feedback form"
        ? "Feedback QR code"
        : "Public page QR code";
  const description =
    entity === "registration form" || entity === "feedback form"
      ? `Scan to open the ${entity}.`
      : `Scan to open the public ${entity} page.`;

  const body = (
    <div ref={bigRef} className="flex flex-col items-center gap-4">
      <div
        className="w-full max-w-[280px] rounded-3xl bg-muted p-3"
        style={{ backgroundImage: HATCH }}
      >
        <div className="rounded-2xl bg-white p-3">
          <TicketQr value={url} size={232} label={description} />
        </div>
      </div>
      <p className="max-w-full truncate type-caption-1 text-muted-foreground" title={url}>
        {url}
      </p>
    </div>
  );

  const downloadButton = (
    <Button
      type="button"
      size="icon"
      className="mx-auto size-14 rounded-full"
      onClick={() => void download()}
      aria-label="Download QR code"
    >
      <Download className="size-6" aria-hidden="true" />
    </Button>
  );

  if (variant === "panel") {
    return (
      <div ref={bigRef} className="flex w-full min-w-0 flex-col items-center gap-2">
        <div className="rounded-2xl bg-muted p-2" style={{ backgroundImage: HATCH }}>
          <TicketQr value={url} size={150} label={description} />
        </div>
        <p className="w-full truncate text-center type-caption-1 text-muted-foreground" title={url}>
          {url}
        </p>
        <Button
          type="button"
          size="icon"
          className="size-11 rounded-full"
          onClick={() => void download()}
          aria-label="Download QR code"
        >
          <Download className="size-5" aria-hidden="true" />
        </Button>
      </div>
    );
  }

  return (
    <>
      {variant === "fold" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Show QR code"
          className="absolute right-0 top-0 size-14 rounded-bl-xl bg-gradient-to-br from-border to-muted [clip-path:polygon(0_0,0_100%,100%_100%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <QrCode className="absolute bottom-2 left-2 size-6 text-orange-500" aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mx-auto block rounded-xl transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Open QR code"
        >
          <TicketQr value={url} size={112} label={description} />
        </button>
      )}
      {isMobile ? (
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerContent>
            <DrawerHeader className="text-left">
              <DrawerTitle>{title}</DrawerTitle>
              <DrawerDescription>{description}</DrawerDescription>
            </DrawerHeader>
            <div className="px-4">{body}</div>
            <DrawerFooter>{downloadButton}</DrawerFooter>
          </DrawerContent>
        </Drawer>
      ) : (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="rounded-[28px] p-6 text-center sm:max-w-sm">
            <DialogTitle className="sr-only">{title}</DialogTitle>
            <DialogDescription className="sr-only">{description}</DialogDescription>
            {body}
            {downloadButton}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
