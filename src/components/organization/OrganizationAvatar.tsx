import { cn } from "@/lib/utils";
import { initialsFor } from "@/services/organization/organization-identity";

/**
 * Organization brand mark: uploaded logo when present, generated initials
 * otherwise. Used in the sidebar, settings and future public surfaces.
 */
export function OrganizationAvatar({
  name,
  logoUrl,
  className,
  textClassName,
}: {
  name: string | null | undefined;
  logoUrl?: string | null;
  className?: string;
  textClassName?: string;
}) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-md bg-primary/10 text-primary",
        className,
      )}
      aria-hidden="true"
    >
      {logoUrl ? (
        <img src={logoUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
      ) : (
        <span className={cn("type-caption-1 font-semibold", textClassName)}>
          {initialsFor(name)}
        </span>
      )}
    </span>
  );
}
