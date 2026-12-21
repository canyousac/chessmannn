import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import {
  addApprovedAdDomain,
  listApprovedAdDomains,
  removeApprovedAdDomain,
} from "@/services/ads/ads.functions";

/** Admin-managed destination domains for sponsored cards. */
export function ApprovedDomainsPanel() {
  const qc = useQueryClient();
  const list = useServerFn(listApprovedAdDomains);
  const add = useServerFn(addApprovedAdDomain);
  const remove = useServerFn(removeApprovedAdDomain);
  const domains = useQuery({ queryKey: ["admin-ad-domains"], queryFn: () => list(), retry: false });
  const [value, setValue] = useState("");
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["admin-ad-domains"] });

  const addMut = useMutation({
    mutationFn: (domain: string) => add({ data: { domain } }),
    onSuccess: (r) => {
      toast.success(`${r.domain} approved`);
      setValue("");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const removeMut = useMutation({
    mutationFn: (domain: string) => remove({ data: { domain } }),
    onSuccess: () => {
      toast.success("Domain removed");
      setPendingRemove(null);
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) addMut.mutate(value.trim());
  };

  return (
    <div className="ads-hosts">
      Approved destinations:
      {domains.data?.map((host) => (
        <span key={host} className="inline-flex items-center gap-1">
          {host}
          <button
            type="button"
            aria-label={`Remove ${host}`}
            className="opacity-60 hover:opacity-100"
            onClick={() => setPendingRemove(host)}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <form onSubmit={submit} className="flex items-center gap-2">
        <Input
          aria-label="Approve a new destination domain"
          placeholder="example.com"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-8 w-40"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={addMut.isPending}>
          <Plus />
          Approve
        </Button>
      </form>
      <ConfirmDialog
        open={pendingRemove !== null}
        onOpenChange={(o) => !o && setPendingRemove(null)}
        title={`Remove ${pendingRemove ?? ""}?`}
        description="Live cards linking to this domain (and its subdomains) stop showing right away."
        confirmLabel="Remove"
        tone="destructive"
        onConfirm={() => pendingRemove && removeMut.mutate(pendingRemove)}
      />
    </div>
  );
}
