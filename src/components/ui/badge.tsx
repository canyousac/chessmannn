import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/*
 * Badges are labels, not decoration: medium weight (never semibold), a soft
 * fill, no shadow and no border unless the variant is explicitly outlined.
 */
const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-[6px] border px-[7px] py-0 text-[0.6875rem] font-medium leading-[18px] tracking-[0.002em] [&>svg]:size-3 [&>svg]:stroke-[2] transition-colors duration-150 ease-[var(--ease-out-ui)] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-control text-text-secondary",
        destructive: "border-transparent bg-destructive-soft text-text-danger",
        outline: "border-separator-strong text-text-secondary",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
