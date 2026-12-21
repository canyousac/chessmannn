// @vitest-environment jsdom
// Manual "Check refund status": reuses reconcileRefund; never creates a refund.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RefundHistory } from "@/components/payment/verification/RefundHistory";
import { reconcileRefund } from "@/services/payment/refund.server";

const REFUND_ID = "3a9bdb35-cf66-4e97-afa2-000000000001";

function fakeSupabase() {
  const rpc = vi.fn(async () => ({ data: null, error: null }));
  const insert = vi.fn();
  const client = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: REFUND_ID,
              provider: "payu",
              status: "processing",
              provider_refund_id: "23040942638",
            },
            error: null,
          }),
        }),
      }),
      insert,
    }),
    rpc,
  };
  return { client: client as never, rpc, insert };
}

describe("reconcileRefund (manual status check)", () => {
  it("PayU success → processing becomes succeeded via the organizer RPC", async () => {
    const { client, rpc } = fakeSupabase();
    const check = vi.fn(async () => ({ outcome: "succeeded" as const, status: "success" }));
    const r = await reconcileRefund(client, REFUND_ID, { checkPayuStatus: check });
    expect(check).toHaveBeenCalledWith("23040942638");
    expect(r).toEqual({ refundId: REFUND_ID, status: "succeeded", check: "succeeded" });
    expect(rpc).toHaveBeenCalledWith(
      "organizer_record_refund_result",
      expect.objectContaining({
        _refund_id: REFUND_ID,
        _status: "succeeded",
        _provider_status: "SUCCESS",
      }),
    );
  });

  it("PayU still processing → remains processing, nothing written", async () => {
    const { client, rpc, insert } = fakeSupabase();
    const r = await reconcileRefund(client, REFUND_ID, {
      checkPayuStatus: async () => ({ outcome: "processing", status: "queued" }),
    });
    expect(r).toMatchObject({ status: "processing", check: "processing" });
    expect(rpc).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("PayU failure → recorded as failed, not retried", async () => {
    const { client, rpc } = fakeSupabase();
    const check = vi.fn(async () => ({ outcome: "failed" as const, status: "failure" }));
    const r = await reconcileRefund(client, REFUND_ID, { checkPayuStatus: check });
    expect(r).toMatchObject({ status: "failed", check: "failed" });
    expect(check).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith(
      "organizer_record_refund_result",
      expect.objectContaining({ _status: "failed" }),
    );
  });

  it("status-check error → remains processing", async () => {
    const { client, rpc } = fakeSupabase();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await reconcileRefund(client, REFUND_ID, {
      checkPayuStatus: async () => {
        throw new Error("timeout");
      },
    });
    expect(r).toMatchObject({ status: "processing", check: "unavailable" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("empty/unknown provider answer → remains processing", async () => {
    const { client, rpc } = fakeSupabase();
    const r = await reconcileRefund(client, REFUND_ID, { checkPayuStatus: async () => null });
    expect(r).toMatchObject({ status: "processing", check: "unavailable" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("Check refund status button", () => {
  afterEach(cleanup);
  const item = {
    id: REFUND_ID,
    amount: 30000,
    currency: "INR",
    status: "processing" as const,
    reason: "r",
    attempt: 1,
    providerRefundId: "23040942638",
    requestedAt: "2026-10-05T06:00:16.000Z",
    decidedAt: null,
  };

  it("is disabled while a check is running", () => {
    const onCheck = vi.fn();
    render(<RefundHistory items={[item]} onCheckStatus={onCheck} checkingId={REFUND_ID} />);
    const btn = screen.getByRole("button", { name: /checking/i });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(onCheck).not.toHaveBeenCalled();
  });

  it("shows only for processing refunds when allowed", () => {
    const onCheck = vi.fn();
    const { rerender } = render(<RefundHistory items={[item]} onCheckStatus={onCheck} />);
    fireEvent.click(screen.getByRole("button", { name: /check refund status/i }));
    expect(onCheck).toHaveBeenCalledWith(REFUND_ID);
    rerender(<RefundHistory items={[{ ...item, status: "succeeded" }]} onCheckStatus={onCheck} />);
    expect(screen.queryByRole("button", { name: /check refund status/i })).toBeNull();
    rerender(<RefundHistory items={[item]} />);
    expect(screen.queryByRole("button", { name: /check refund status/i })).toBeNull();
  });
});
