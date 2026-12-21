import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { cn } from "@/lib/utils";
import {
  focusClass,
  navTabListClass,
  navTabTriggerClass,
  segmentedListClass,
  segmentedTriggerClass,
} from "./tab-styles";

/*
 * ONE GLOBAL TAB SYSTEM.
 *
 * Navigation tabs (switching between sibling views) are quiet text tabs sitting
 * on a hairline baseline with a single 2px indicator under the selected item.
 * There is exactly one active signal: the indicator, supported by text
 * contrast/weight. No pill, no filled surface, no accent background.
 *
 * Tab switching happens dozens of times a day, so motion is deliberately
 * near-imperceptible: a short colour fade only, no sliding indicator.
 *
 * Segmented controls (choosing a mode/option inside a view) stay a separate
 * semantic pattern, but share typography, colours, radius language, focus and
 * interaction states — see `segmentedListClass` / `segmentedTriggerClass`.
 *
 * These class constants are the single source of truth. Screens must not
 * redefine tab appearance locally.
 */

const Tabs = TabsPrimitive.Root;

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List ref={ref} className={cn(navTabListClass, className)} {...props} />
));
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger ref={ref} className={cn(navTabTriggerClass, className)} {...props} />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

/** Segmented variants for compact mode selection inside a view. */
const SegmentedTabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List ref={ref} className={cn(segmentedListClass, className)} {...props} />
));
SegmentedTabsList.displayName = "SegmentedTabsList";

const SegmentedTabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger ref={ref} className={cn(segmentedTriggerClass, className)} {...props} />
));
SegmentedTabsTrigger.displayName = "SegmentedTabsTrigger";

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn("mt-4 focus-visible:outline-none", focusClass, className)}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent, SegmentedTabsList, SegmentedTabsTrigger };
