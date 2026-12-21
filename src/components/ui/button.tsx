import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

/*
 * Button geometry (Apple-inspired foundation):
 * - one control radius (--radius-md, 8px); nothing pill-shaped unless the
 *   variant is explicitly a pill
 * - 13px medium label with slightly negative tracking, optically centred
 * - a single filled action per view: `default` and `destructive` carry a
 *   fill, secondary → outline → ghost get progressively quieter
 * - pressed state is tactile: the fill darkens one step and the surface
 *   scales by 2.4% for 60ms, transform-only and reduced-motion aware
 * - one focus treatment: a 2px accent ring at 2px offset
 */
const buttonVariants = cva(
  [
    "inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full",
    "text-[0.8438rem] font-semibold leading-none tracking-[-0.004em] cursor-pointer",

    "transition-[background-color,color,box-shadow,border-color,transform,opacity] duration-150 ease-[var(--ease-out-ui)]",
    "active:scale-[0.976] active:duration-[60ms] motion-reduce:active:scale-100",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45",
    "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.75]",
  ].join(" "),
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[0_1px_1px_oklch(0.21_0.02_264/0.14)] hover:bg-primary-hover active:bg-primary-pressed active:shadow-none",
        destructive:
          "bg-destructive text-destructive-foreground shadow-[0_1px_1px_oklch(0.21_0.02_264/0.14)] hover:brightness-[0.95] active:brightness-[0.9] active:shadow-none",
        outline:
          "border border-separator-strong bg-surface-0 text-foreground shadow-[0_1px_1px_oklch(0.21_0.02_264/0.03)] hover:bg-control-hover active:bg-control-pressed active:shadow-none dark:bg-transparent",
        secondary:
          "bg-control text-foreground shadow-none hover:bg-control-hover active:bg-control-pressed",
        ghost:
          "text-text-secondary hover:bg-control-hover hover:text-foreground active:bg-control-pressed",
        link: "text-link underline-offset-[3px] hover:underline active:scale-100 active:opacity-70",
        register:
          "bg-register text-register-foreground rounded-full font-semibold shadow-[var(--shadow-register)] transition-all hover:-translate-y-0.5 hover:brightness-105",
        registerGold:
          "bg-gold text-gold-foreground rounded-full font-semibold shadow-[var(--shadow-gold)] transition-all hover:-translate-y-0.5 hover:brightness-110",
        pill: "rounded-full bg-control text-foreground hover:bg-control-hover active:bg-control-pressed",
        action:
          "rounded-full bg-action text-action-foreground shadow-[var(--shadow-action)] transition-all hover:-translate-y-0.5 hover:brightness-105",
      },
      // Touch first: on a phone every control keeps a comfortable target, then
      // settles back to the compact desktop height from `sm` up.
      size: {
        default: "h-10 px-4.5 text-sm sm:h-9 sm:px-4 sm:text-[0.8438rem]",
        sm: "h-9 px-4 text-[0.8125rem] sm:h-8 sm:px-3.5 sm:text-[0.8125rem]",
        lg: "h-11 px-6 text-[0.9375rem] sm:h-10 sm:text-sm",
        icon: "h-10 w-10 px-0 sm:h-9 sm:w-9 [&_svg]:size-[18px] sm:[&_svg]:size-4",
        round: "h-11 w-11 rounded-full px-0 [&_svg]:size-5 sm:h-10 sm:w-10 sm:[&_svg]:size-[18px]",
        pill: "h-11 px-6 text-[0.9375rem] sm:h-10 sm:text-[0.8438rem]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /**
   * The action this button triggers is in flight. Shows a spinner in place of
   * the leading icon, marks the control busy for assistive technology and
   * blocks a second submission — so "disabled because submitting" reads
   * differently from "disabled because unavailable".
   */
  loading?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, loading = false, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    if (asChild) {
      return (
        <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props}>
          {children}
        </Comp>
      );
    }
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
        aria-busy={loading || undefined}
        disabled={loading || props.disabled}
      >
        {loading ? (
          <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
        ) : null}
        {children}
      </Comp>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
