// Phase 3.5 — payment proof viewer.
//
// Zoom, rotate and fit are pure derivations from the engine (`clampProofZoom`,
// `nextRotation`). The image is lazily loaded and every control is a real
// button with an accessible name.

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { PROOF_ZOOM_STEP, clampProofZoom, nextRotation, type ProofFit } from "@/lib/payment";

export interface ProofViewerProps {
  url: string | null;
  alt: string;
}

export function ProofViewer({ url, alt }: ProofViewerProps) {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [fit, setFit] = useState<ProofFit>("width");

  if (!url) {
    return (
      <div className="text-muted-foreground flex h-64 items-center justify-center rounded-lg border border-dashed type-subheadline">
        No payment screenshot on file.
      </div>
    );
  }

  const fitClass =
    fit === "width" ? "w-full h-auto" : fit === "height" ? "h-96 w-auto" : "max-w-none";

  return (
    <figure className="space-y-2">
      <div
        role="group"
        aria-label="Screenshot controls"
        className="flex flex-wrap items-center gap-2"
      >
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11"
          aria-label="Zoom out"
          onClick={() => setZoom((current) => clampProofZoom(current - PROOF_ZOOM_STEP))}
        >
          −
        </Button>
        <span aria-live="polite" className="type-subheadline tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11"
          aria-label="Zoom in"
          onClick={() => setZoom((current) => clampProofZoom(current + PROOF_ZOOM_STEP))}
        >
          +
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11"
          aria-label="Rotate left"
          onClick={() => setRotation((current) => nextRotation(current, -90))}
        >
          Rotate left
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-11"
          aria-label="Rotate right"
          onClick={() => setRotation((current) => nextRotation(current, 90))}
        >
          Rotate right
        </Button>
        <Button
          type="button"
          size="sm"
          variant={fit === "width" ? "default" : "outline"}
          className="min-h-11"
          aria-pressed={fit === "width"}
          onClick={() => setFit("width")}
        >
          Fit width
        </Button>
        <Button
          type="button"
          size="sm"
          variant={fit === "height" ? "default" : "outline"}
          className="min-h-11"
          aria-pressed={fit === "height"}
          onClick={() => setFit("height")}
        >
          Fit height
        </Button>
      </div>
      <div className="bg-muted/30 max-h-[28rem] overflow-auto rounded-lg border p-2">
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          className={fitClass}
          style={{
            transform: `rotate(${rotation}deg) scale(${zoom})`,
            transformOrigin: "top left",
          }}
        />
      </div>
      <figcaption className="text-muted-foreground type-caption-1">
        Rotated {rotation}°, zoom {Math.round(zoom * 100)}%.
      </figcaption>
    </figure>
  );
}
