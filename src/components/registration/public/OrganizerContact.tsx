// Organizer contact links shown wherever a registrant may get stuck.
// Presentation only: values come from the saved "Hosted by" branding.

import { Mail, Phone } from "lucide-react";

import { WhatsappLogo } from "@/components/registration/public/WhatsappLogo";

export interface OrganizerContactInfo {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
}

function digits(phone: string): string {
  return phone.replace(/[^\d]/g, "");
}

export function hasOrganizerContact(c: OrganizerContactInfo | null | undefined): boolean {
  return Boolean(c && (c.phone?.trim() || c.email?.trim()));
}

export function OrganizerContact({
  contact,
  className = "",
}: {
  contact: OrganizerContactInfo | null | undefined;
  className?: string;
}) {
  if (!contact || !hasOrganizerContact(contact)) return null;
  const phone = contact.phone?.trim() || null;
  const email = contact.email?.trim() || null;
  const wa = phone ? digits(phone) : "";
  const link =
    "inline-flex min-h-10 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
  return (
    <div className={`flex flex-wrap items-center justify-center gap-2 ${className}`}>
      {phone ? (
        <a className={link} href={`tel:${phone.replace(/\s+/g, "")}`}>
          <Phone className="size-4" aria-hidden="true" />
          {phone}
        </a>
      ) : null}
      {wa.length >= 8 ? (
        <a className={link} href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer">
          <WhatsappLogo className="h-4 w-auto" />
          WhatsApp
        </a>
      ) : null}
      {email ? (
        <a className={link} href={`mailto:${email}`}>
          <Mail className="size-4" aria-hidden="true" />
          {email}
        </a>
      ) : null}
    </div>
  );
}
