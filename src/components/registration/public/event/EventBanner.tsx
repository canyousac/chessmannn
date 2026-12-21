// Primary event media: the organizer's configured banner, shown wide.
// Presentation only — sources come from existing branding data. A banner that
// fails to load is hidden rather than leaving a broken image on a public page.

import { useState } from "react";

import { DEFAULT_EVENT_BANNER } from "@/lib/events/default-banner";
import {
  emptyBranding,
  resolveHeroSources,
  type HeroImages,
} from "@/lib/events/registration-branding";

export function EventBanner({
  images = emptyBranding.hero,
  name,
}: {
  images?: HeroImages;
  name: string;
}) {
  const [failed, setFailed] = useState(false);
  const sources = resolveHeroSources(images, DEFAULT_EVENT_BANNER);
  if (failed) return null;

  return (
    <picture>
      <source media="(min-width: 1024px)" srcSet={sources.desktop} />
      <source media="(min-width: 640px)" srcSet={sources.tablet} />
      <img
        src={sources.mobile}
        alt={`${name} banner`}
        width={1600}
        height={640}
        onError={() => setFailed(true)}
        className="bg-surface-1 border-hairline block max-h-[24rem] w-full rounded-xl border object-cover"
      />
    </picture>
  );
}
