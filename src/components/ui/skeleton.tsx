import { cn } from "@/lib/utils";

/** Loading placeholders breathe rather than flash. */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("animate-pulse rounded-md bg-control", className)} {...props} />;
}

export { Skeleton };
