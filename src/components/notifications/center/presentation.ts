// Phase 5.7 — shared presentation helpers for the Notification Center.

import type { LucideIcon } from "lucide-react";
import {
  CircleAlert,
  CircleCheck,
  Clock,
  MessageCircle,
  Bell,
  Mail,
  SkipForward,
} from "lucide-react";

export const CHANNEL_LABELS: Record<string, string> = {
  in_app: "In-app",
  whatsapp: "WhatsApp",
  email: "Email",
  sms: "SMS",
  push: "Push",
};

export const CHANNEL_ICONS: Record<string, LucideIcon> = {
  in_app: Bell,
  whatsapp: MessageCircle,
  email: Mail,
  sms: MessageCircle,
  push: Bell,
};

export const STATUS_ICONS: Record<string, LucideIcon> = {
  sent: CircleCheck,
  failed: CircleAlert,
  suppressed: CircleAlert,
  pending: Clock,
  routed: Clock,
  skipped: SkipForward,
};

export const STATUS_LABELS: Record<string, string> = {
  sent: "Sent",
  failed: "Failed",
  suppressed: "Suppressed",
  pending: "Pending",
  routed: "Routed",
  skipped: "Skipped",
};

export function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "sent") return "default";
  if (status === "failed" || status === "suppressed") return "destructive";
  if (status === "skipped") return "outline";
  return "secondary";
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function relativeTime(iso: string | null): string {
  if (!iso) return "—";
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}
