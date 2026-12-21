// Email is mandatory on every public registration form.
//
// Applied at runtime to the stored field descriptors, so existing forms gain a
// required Email field without organizers editing or re-saving them. Used by
// every public render, validation and self-service edit path (client + server).

import type { RegistrationFieldDescriptor } from "./fieldTypes";

export const MANDATORY_EMAIL_FIELD: RegistrationFieldDescriptor = {
  key: "email",
  label: "Email",
  type: "email",
  required: true,
  system: true,
  helpText: "Used for your payment receipt and registration updates.",
  config: { placeholder: "you@example.com" },
};

/**
 * Returns descriptors where `email` exists, is required and visible. A missing
 * email field is inserted right after `full_name` (or first). Pure.
 */
export function withMandatoryEmail(
  descriptors: readonly RegistrationFieldDescriptor[],
): RegistrationFieldDescriptor[] {
  const list = Array.isArray(descriptors) ? descriptors : [];
  const existing = list.find((d) => d.key === "email");
  if (existing) {
    return list.map((d) => {
      if (d.key !== "email") return d;
      const config = { ...(d.config ?? {}) };
      delete (config as { hidden?: boolean }).hidden;
      delete (config as { visibleWhen?: unknown }).visibleWhen;
      return { ...d, type: "email", system: true, required: true, config };
    });
  }
  // Order by stored position so the insert lands right after the name.
  const ordered = list
    .map((d, i) => ({ d, i }))
    .sort((a, b) => (a.d.position ?? a.i) - (b.d.position ?? b.i) || a.i - b.i)
    .map((x) => x.d);
  const nameIndex = ordered.findIndex((d) => d.key === "full_name");
  const at = nameIndex >= 0 ? nameIndex + 1 : 0;
  const result = [...ordered.slice(0, at), MANDATORY_EMAIL_FIELD, ...ordered.slice(at)];
  // Re-number positions so ordering is stable after normalization.
  return result.map((d, i) => ({ ...d, position: i }));
}
