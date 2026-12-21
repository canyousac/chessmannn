// Gallery of organizer-uploaded event images with an accessible lightbox.
// Renders nothing when the event has no images.

import { useState } from "react";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export interface EventGalleryProps {
  images: readonly string[];
  /** Event name, used to build accessible alt text. */
  eventName: string;
}

export function EventGallery({ images, eventName }: EventGalleryProps) {
  const [active, setActive] = useState<string | null>(null);
  if (images.length === 0) return null;

  return (
    <section aria-labelledby="event-gallery" className="space-y-3">
      <h2 id="event-gallery" className="text-base font-medium">
        Gallery
      </h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {images.map((src, index) => (
          <li key={src}>
            <button
              type="button"
              onClick={() => setActive(src)}
              className="focus-visible:ring-ring block w-full overflow-hidden rounded-lg border focus-visible:ring-2 focus-visible:outline-none"
              aria-label={`Open image ${index + 1} of ${eventName}`}
            >
              <img
                src={src}
                alt={`${eventName} photo ${index + 1}`}
                loading="lazy"
                className="aspect-[4/3] w-full object-cover"
              />
            </button>
          </li>
        ))}
      </ul>

      <Dialog open={active !== null} onOpenChange={(open) => !open && setActive(null)}>
        <DialogContent className="max-w-3xl">
          <DialogTitle className="sr-only">{eventName} image</DialogTitle>
          {active ? (
            <img src={active} alt={`${eventName} enlarged photo`} className="w-full rounded-xl" />
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}
