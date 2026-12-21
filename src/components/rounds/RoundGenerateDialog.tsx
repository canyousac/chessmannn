import { ResponsiveDialog } from "@/components/common/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import "@/styles/round-generate.css";

export interface RoundEligibilityPreview {
  uses_check_in: boolean;
  eligible: number;
  not_checked_in: number;
  withdrawn: number;
}

interface Props {
  open: boolean;
  roundNumber: number;
  regenerate: boolean;
  eligibility?: RoundEligibilityPreview;
  enrolledCount: number;
  loading: boolean;
  failed: boolean;
  busy: boolean;
  onDismiss: () => void;
  onConfirm: () => void;
}

export function RoundGenerateDialog(props: Props) {
  const pool = props.eligibility;
  const eligible = pool?.uses_check_in ? pool.eligible : props.enrolledCount;
  const absent = pool?.uses_check_in ? pool.not_checked_in : 0;
  const withdrawn = pool?.withdrawn ?? 0;
  const ready = !props.loading && !props.failed && !!pool;
  const enough = eligible >= 2;
  const boards = Math.floor(eligible / 2);
  const bye = enough ? eligible % 2 : 0;
  const verb = props.regenerate ? "Regenerate" : "Generate";
  const description = props.loading
    ? "Checking who is checked in…"
    : props.failed
      ? "Could not check eligible players. Close and try again."
      : pool?.uses_check_in
        ? "Only checked-in, eligible players are paired. Anyone who checks in later can join a future round."
        : "This tournament has no registrations; the enrolled list is used.";

  return (
    <ResponsiveDialog
      open={props.open}
      onOpenChange={(open) => !open && !props.busy && props.onDismiss()}
      title={`${verb} round ${props.roundNumber}`}
      description={description}
      className="round-generate round-generate-desktop"
      sheetClassName="round-generate round-generate-sheet"
      headerClassName="round-generate-header"
      showCloseButton={false}
      footer={
        <div className="round-generate-actions">
          <Button variant="outline" disabled={props.busy} onClick={props.onDismiss}>
            Cancel
          </Button>
          <Button disabled={!ready || !enough} loading={props.busy} onClick={props.onConfirm}>
            {verb} round
          </Button>
        </div>
      }
    >
      {ready ? (
        <>
          <div className="round-generate-hero">
            <span className="round-generate-number">{eligible}</span>
            <div>
              <b>{eligible === 1 ? "player" : "players"} will be paired</b>
              <small>
                {enough ? (
                  <>
                    {boards} {boards === 1 ? "board" : "boards"}
                    {bye ? (
                      <>
                        {" "}
                        · <span className="round-generate-bye">1 bye</span>
                      </>
                    ) : null}
                  </>
                ) : (
                  "Not enough players yet"
                )}
              </small>
            </div>
          </div>
          <div className="round-generate-bar" aria-hidden="true">
            {[
              ["eligible", eligible - bye],
              ["bye-segment", bye],
              ["absent", absent],
              ["withdrawn", withdrawn],
            ].map(([kind, count]) =>
              Number(count) > 0 ? (
                <i
                  key={kind}
                  className={`round-generate-${kind}`}
                  style={{ flex: Number(count) }}
                />
              ) : null,
            )}
          </div>
          <div>
            {[
              {
                kind: "eligible",
                label: "Eligible",
                detail: pool?.uses_check_in
                  ? "Checked in, will be paired"
                  : "Enrolled, will be paired",
                count: eligible,
              },
              {
                kind: "absent",
                label: "Not checked in",
                detail: "Can join a future round",
                count: absent,
              },
              {
                kind: "withdrawn",
                label: "Withdrawn",
                detail: "Won’t be paired",
                count: withdrawn,
              },
            ].map((row) => (
              <div className="round-generate-row" key={row.kind}>
                <i className={`round-generate-${row.kind}`} aria-hidden="true" />
                <div>
                  <span>{row.label}</span>
                  <small>{row.detail}</small>
                </div>
                <strong>{row.count}</strong>
              </div>
            ))}
          </div>
          {!enough ? (
            <p className="round-generate-warning" role="status">
              At least 2 eligible players are needed to generate a round.
            </p>
          ) : null}
        </>
      ) : null}
    </ResponsiveDialog>
  );
}
