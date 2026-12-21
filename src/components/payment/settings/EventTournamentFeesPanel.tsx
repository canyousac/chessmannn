import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { useEventTournaments } from "@/components/registration/builder/useEventTournaments";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toastError } from "@/lib/errors/toast";
import { formatPaymentAmount } from "@/lib/payment";
import {
  getTournamentPaymentSettings,
  saveTournamentPaymentSettings,
} from "@/services/payment/organizationPayment.functions";

export interface EventTournamentFeesPanelProps {
  eventId: string;
}

export function EventTournamentFeesPanel({ eventId }: EventTournamentFeesPanelProps) {
  const { tournaments, isLoading, error } = useEventTournaments(eventId);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tournament entry fees</CardTitle>
        <CardDescription>
          View and edit each tournament&apos;s entry fee. Event-level pricing remains separate and
          takes precedence when configured; existing payment records are unchanged.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div
            className="flex flex-col gap-3"
            aria-busy="true"
            aria-label="Loading event tournaments"
          >
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : error ? (
          <Alert variant="destructive">
            <AlertTitle>Could not load this event&apos;s tournaments</AlertTitle>
            <AlertDescription>Refresh the page and try again.</AlertDescription>
          </Alert>
        ) : tournaments.length === 0 ? (
          <p className="text-muted-foreground text-sm leading-relaxed">
            This event does not have any tournaments yet.
          </p>
        ) : (
          <ul className="divide-border divide-y">
            {tournaments.map((tournament) => (
              <TournamentFeeRow
                key={tournament.id}
                eventId={eventId}
                tournamentId={tournament.id}
                tournamentName={tournament.name}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function TournamentFeeRow({
  eventId,
  tournamentId,
  tournamentName,
}: {
  eventId: string;
  tournamentId: string;
  tournamentName: string;
}) {
  const queryClient = useQueryClient();
  const loadFn = useServerFn(getTournamentPaymentSettings);
  const saveFn = useServerFn(saveTournamentPaymentSettings);
  const queryKey = ["tournament-payment-settings", tournamentId];
  const settings = useQuery({
    queryKey,
    queryFn: () => loadFn({ data: { tournamentId } }),
  });
  const [editing, setEditing] = useState(false);
  const [entryFee, setEntryFee] = useState("0");
  const [currency, setCurrency] = useState("INR");
  const [validationError, setValidationError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (amount: number) =>
      saveFn({
        data: {
          tournamentId,
          provider: settings.data?.provider ?? null,
          entryFee: amount,
          currency: currency.toUpperCase(),
          customInstructions: settings.data?.custom_instructions ?? null,
          allowFreeRegistration: settings.data?.allow_free_registration ?? false,
        },
      }),
    onSuccess: async (row) => {
      const formKey = ["registration-form", eventId] as const;
      await Promise.all([
        queryClient.cancelQueries({ queryKey, exact: true }),
        queryClient.cancelQueries({ queryKey: formKey, exact: true }),
      ]);
      queryClient.setQueryData(queryKey, row);
      void queryClient.invalidateQueries({ queryKey: formKey, exact: true });
      setEditing(false);
      setValidationError(null);
      toast.success(`${tournamentName} entry fee saved`);
    },
    onError: (error: unknown) => toastError(error, `Could not save ${tournamentName}'s entry fee`),
  });

  function startEditing() {
    setEntryFee(String(Number(settings.data?.entry_fee ?? 0)));
    setCurrency(settings.data?.currency ?? "INR");
    setValidationError(null);
    setEditing(true);
  }

  function cancelEditing() {
    setEntryFee(String(Number(settings.data?.entry_fee ?? 0)));
    setCurrency(settings.data?.currency ?? "INR");
    setValidationError(null);
    setEditing(false);
  }

  function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(entryFee);
    if (entryFee.trim() === "" || !Number.isFinite(amount) || amount < 0 || amount > 1_000_000) {
      setValidationError("Enter an amount from 0 to 1,000,000.");
      return;
    }
    save.mutate(amount);
  }

  if (settings.isPending) {
    return (
      <li className="py-3">
        <Skeleton className="h-16 w-full" />
      </li>
    );
  }

  if (settings.isError) {
    return (
      <li className="py-3">
        <Alert variant="destructive">
          <AlertTitle>{tournamentName}: fee unavailable</AlertTitle>
          <AlertDescription>
            Refresh the page to reload this tournament&apos;s payment settings.
          </AlertDescription>
        </Alert>
      </li>
    );
  }

  const savedAmount = Number(settings.data?.entry_fee ?? 0);
  const savedCurrency = settings.data?.currency ?? "INR";
  const currencies = Array.from(new Set(["INR", "USD", "EUR", savedCurrency]));
  const feeInputId = `tournament-fee-${tournamentId}`;
  const currencyInputId = `tournament-currency-${tournamentId}`;
  const validationId = `${feeInputId}-error`;

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      {editing ? (
        <form className="flex flex-col gap-4" noValidate onSubmit={handleSave}>
          <h3 className="font-medium">{tournamentName}</h3>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex flex-col gap-2 sm:min-w-0 sm:flex-1">
              <Label htmlFor={feeInputId}>Entry fee</Label>
              <Input
                id={feeInputId}
                type="number"
                min={0}
                max={1_000_000}
                step="0.01"
                inputMode="decimal"
                value={entryFee}
                aria-invalid={validationError !== null}
                aria-describedby={validationError ? validationId : undefined}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    (event.nativeEvent.isComposing || event.keyCode === 229)
                  ) {
                    event.preventDefault();
                  }
                }}
                onChange={(event) => {
                  setEntryFee(event.target.value);
                  setValidationError(null);
                }}
              />
              {validationError ? (
                <p id={validationId} className="text-destructive text-sm" role="alert">
                  {validationError}
                </p>
              ) : null}
            </div>
            <div className="flex flex-col gap-2 sm:w-32">
              <Label htmlFor={currencyInputId}>Currency</Label>
              <Select value={currency} onValueChange={(value) => value && setCurrency(value)}>
                <SelectTrigger id={currencyInputId}>
                  <SelectValue>{currency}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {currencies.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" disabled={save.isPending}>
                {save.isPending ? "Saving…" : "Save"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={save.isPending}
                onClick={cancelEditing}
              >
                Cancel
              </Button>
            </div>
          </div>
          <p className="text-muted-foreground text-sm leading-relaxed">
            Existing payment provider and instructions are preserved.
          </p>
        </form>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="font-medium">{tournamentName}</h3>
            <p className="text-muted-foreground text-sm leading-relaxed">
              {formatPaymentAmount(savedAmount, savedCurrency)} <span>{savedCurrency}</span>
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={`Edit ${tournamentName} entry fee`}
            onClick={startEditing}
          >
            Edit
          </Button>
        </div>
      )}
    </li>
  );
}
