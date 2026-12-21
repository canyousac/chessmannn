import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * Toasts read as a floating material: dialog radius, soft elevation and a
 * hairline edge instead of a grey outline. Behaviour is Sonner's default.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-xl group-[.toaster]:bg-popover group-[.toaster]:text-popover-foreground group-[.toaster]:border-separator group-[.toaster]:shadow-elevation-lg group-[.toaster]:type-footnote",
          title: "group-[.toast]:font-medium group-[.toast]:tracking-[-0.006em]",
          description: "group-[.toast]:text-text-secondary",
          actionButton:
            "group-[.toast]:rounded-md group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:rounded-md group-[.toast]:bg-surface-2 group-[.toast]:text-text-secondary",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
