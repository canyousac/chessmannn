import type { ReactNode } from "react";

interface ResponsiveStatusLayoutsProps {
  mobile: ReactNode;
  wide: ReactNode;
}

export function ResponsiveStatusLayouts({ mobile, wide }: ResponsiveStatusLayoutsProps) {
  return (
    <>
      <div className="relative block min-[640px]:hidden">{mobile}</div>
      <div className="hidden min-[640px]:block">{wide}</div>
    </>
  );
}
