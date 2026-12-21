import { useState } from "react";
import { Image, RotateCcw, Search } from "lucide-react";
import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fieldClassName } from "@/components/ui/input";
import { CORNER_ART_CATEGORIES, filterCornerArt } from "@/lib/events/corner-art-selection";
import { cn } from "@/lib/utils";

export function CornerArtPicker({
  open,
  onOpenChange,
  selected,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selected: string;
  onPick: (id: string | null) => void;
}) {
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const assets = filterCornerArt(category, search);
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        <>
          <Image aria-hidden="true" className="size-5" /> Corner artwork
        </>
      }
      className="flex max-h-[85dvh] flex-col sm:max-w-3xl"
      footer={
        <Button
          variant="ghost"
          onClick={() => {
            onPick(null);
            onOpenChange(false);
          }}
        >
          <RotateCcw /> Automatic artwork
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <select
            aria-label="Artwork category"
            className={cn(fieldClassName, "sm:w-72")}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {CORNER_ART_CATEGORIES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label} ({item.count})
              </option>
            ))}
          </select>
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-2.5 left-3 size-4 text-text-secondary"
            />
            <Input
              aria-label="Search artwork"
              placeholder="Search artwork"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
        </div>
        <p className="text-sm text-text-secondary" role="status">
          {assets.length} designs
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {assets.map((art) => (
            <Button
              key={art.id}
              variant="outline"
              aria-label={art.displayName}
              aria-pressed={selected === art.id}
              className={cn(
                "h-auto min-w-0 flex-col gap-2 rounded-lg p-3 whitespace-normal tracking-normal sm:h-auto",
                selected === art.id && "border-primary bg-primary/5 ring-1 ring-primary",
              )}
              onClick={() => {
                onPick(art.id);
                onOpenChange(false);
              }}
            >
              <span className="flex aspect-[4/3] w-full shrink-0 items-center justify-center overflow-hidden">
                <img
                  src={art.path}
                  alt=""
                  loading="lazy"
                  width={art.width}
                  height={art.height}
                  className="max-h-full max-w-full object-contain"
                />
              </span>
              <span className="min-h-8 w-full text-center text-xs leading-4 break-words">
                {art.displayName}
              </span>
              <span className="w-full text-center text-xs font-normal leading-4 text-text-secondary break-words">
                {art.categoryLabel}
              </span>
            </Button>
          ))}
        </div>
        {assets.length === 0 ? (
          <p className="py-8 text-center text-sm text-text-secondary">No matching artwork</p>
        ) : null}
      </div>
    </ResponsiveDialog>
  );
}
