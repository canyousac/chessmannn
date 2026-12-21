import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { getPlayerDetailsExport } from "@/services/player/playerDetailsExport.functions";
import { preparePlayerDetailsDownload } from "@/lib/export/player-details-download";
import { playerDetailsFilename } from "@/lib/export/player-details";
import { toastError } from "@/lib/errors/toast";

export function usePlayerDetailsExport(
  scope: "event" | "tournament",
  id: string,
  selected: () => string[],
) {
  const getExport = useServerFn(getPlayerDetailsExport);
  const [open, setOpen] = useState(false);
  const [prepared, setPrepared] = useState<{ filename: string; download: () => void } | null>(null);
  const exportSelected = async () => {
    setPrepared(null);
    setOpen(true);
    try {
      const sheet = await getExport({ data: { scope, id, selected: selected() } });
      const download = await preparePlayerDetailsDownload(sheet);
      setPrepared({ filename: playerDetailsFilename(sheet.name), download });
    } catch (error) {
      setOpen(false);
      toastError(error, "We couldn't export these players. Please try again.");
    }
  };
  const exportDialog = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Export players</DialogTitle>
        {prepared ? (
          <>
            <p className="text-muted-foreground break-words">{prepared.filename}</p>
            <Button
              onClick={() => {
                prepared.download();
                setOpen(false);
              }}
            >
              <Download aria-hidden="true" /> Download Excel
            </Button>
          </>
        ) : (
          <p role="status" className="text-muted-foreground">
            Preparing Excel file…
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
  return { exportSelected, exportDialog };
}
