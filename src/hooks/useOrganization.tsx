import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { CurrentOrganization } from "@/services/organization/organizations.functions";

interface OrganizationContextValue {
  organization: CurrentOrganization | null;
  email: string | null;
  displayName: string | null;
  setOrganization: (org: CurrentOrganization) => void;
}

const OrganizationContext = createContext<OrganizationContextValue | null>(null);

export function OrganizationProvider({
  children,
  organization = null,
  email = null,
  displayName = null,
  setOrganization,
}: {
  children: ReactNode;
  organization?: CurrentOrganization | null;
  email?: string | null;
  displayName?: string | null;
  setOrganization: (org: CurrentOrganization) => void;
}) {
  const value = useMemo(
    () => ({ organization, email, displayName, setOrganization }),
    [organization, email, displayName, setOrganization],
  );

  return <OrganizationContext.Provider value={value}>{children}</OrganizationContext.Provider>;
}

export function useOrganization(): OrganizationContextValue {
  const ctx = useContext(OrganizationContext);
  if (!ctx) {
    throw new Error("useOrganization must be used inside <OrganizationProvider>");
  }
  return ctx;
}

/** Same context, but returns null outside the provider (e.g. isolated tests). */
export function useOptionalOrganization(): OrganizationContextValue | null {
  return useContext(OrganizationContext);
}
