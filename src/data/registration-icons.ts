// Logo collection for tournament cards on the public event registration page.
// Add entries here to extend the library available to organizers.

import {
  Award,
  Castle,
  Crown,
  Flame,
  Gem,
  Medal,
  Rocket,
  Shield,
  Sparkles,
  Star,
  Swords,
  Target,
  Timer,
  Trophy,
  Zap,
  type LucideIcon,
} from "lucide-react";

export const iconCollection = {
  blitz: { label: "Blitz Timer", Icon: Timer },
  rapid: { label: "Rapid Bolt", Icon: Zap },
  crown: { label: "Crown", Icon: Crown },
  trophy: { label: "Trophy", Icon: Trophy },
  medal: { label: "Medal", Icon: Medal },
  award: { label: "Award", Icon: Award },
  star: { label: "Star", Icon: Star },
  swords: { label: "Swords", Icon: Swords },
  shield: { label: "Shield", Icon: Shield },
  castle: { label: "Rook", Icon: Castle },
  flame: { label: "Flame", Icon: Flame },
  rocket: { label: "Rocket", Icon: Rocket },
  target: { label: "Target", Icon: Target },
  gem: { label: "Gem", Icon: Gem },
  sparkles: { label: "Sparkles", Icon: Sparkles },
} satisfies Record<string, { label: string; Icon: LucideIcon }>;

export type IconKey = keyof typeof iconCollection;

export const iconKeys = Object.keys(iconCollection) as IconKey[];

/** Default card icon — matches the built-in design. */
export const DEFAULT_CARD_ICON: IconKey = "trophy";

export function getIcon(key: string | undefined | null, fallback: IconKey = DEFAULT_CARD_ICON) {
  return (iconCollection[key as IconKey] ?? iconCollection[fallback]).Icon;
}
