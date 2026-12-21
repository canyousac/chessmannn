import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPublicPaymentContext } from "@/services/payment/publicPayment.functions";
import type { PublicPaymentContext } from "@/services/payment/payment.types";
import { getPublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";
import type { PublicRegistrationStatus } from "@/services/registration/registrationConfirmation.functions";
import { loadPublicStatusPageData } from "@/services/registration/publicStatusPage.loader";

vi.mock("@/services/payment/publicPayment.functions", () => ({
  getPublicPaymentContext: vi.fn(),
}));
vi.mock("@/services/registration/registrationConfirmation.functions", () => ({
  getPublicRegistrationStatus: vi.fn(),
}));

const getStatus = vi.mocked(getPublicRegistrationStatus);
const getPaymentContext = vi.mocked(getPublicPaymentContext);

function registration(paymentStatus: string | null): PublicRegistrationStatus {
  return {
    paymentToken: "payment-owner-token",
    paymentStatus,
  } as unknown as PublicRegistrationStatus;
}

function paymentContext(paymentStatus: string): PublicPaymentContext {
  return {
    payment: { status: paymentStatus },
  } as unknown as PublicPaymentContext;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

beforeEach(() => vi.resetAllMocks());

describe("public registration status page loader", () => {
  it("waits for pending payment context before exposing registration data to render", async () => {
    const pendingStatus = registration("submitted");
    const payment = deferred<PublicPaymentContext>();
    getStatus.mockResolvedValue(pendingStatus);
    getPaymentContext.mockReturnValue(payment.promise);

    let resolved = false;
    const load = loadPublicStatusPageData("public-token").then((data) => {
      resolved = true;
      return data;
    });

    await vi.waitFor(() => expect(getPaymentContext).toHaveBeenCalledOnce());
    expect(resolved).toBe(false);
    payment.resolve(paymentContext("submitted"));

    await expect(load).resolves.toEqual({
      status: pendingStatus,
      paymentContext: paymentContext("submitted"),
    });
  });

  it("returns verified registration and payment facts together", async () => {
    const verifiedStatus = registration("approved");
    const verifiedPayment = paymentContext("approved");
    getStatus.mockResolvedValue(verifiedStatus);
    getPaymentContext.mockResolvedValue(verifiedPayment);

    await expect(loadPublicStatusPageData("public-token")).resolves.toEqual({
      status: verifiedStatus,
      paymentContext: verifiedPayment,
    });
  });

  it("returns failed payment facts with the status snapshot", async () => {
    const failedStatus = registration("rejected");
    const failedPayment = paymentContext("rejected");
    getStatus.mockResolvedValue(failedStatus);
    getPaymentContext.mockResolvedValue(failedPayment);

    await expect(loadPublicStatusPageData("public-token")).resolves.toEqual({
      status: failedStatus,
      paymentContext: failedPayment,
    });
  });

  it("refreshes both server snapshots when a pending status page is loaded again", async () => {
    const firstStatus = registration("submitted");
    const refreshedStatus = registration("submitted");
    const firstPayment = paymentContext("submitted");
    const refreshedPayment = paymentContext("pending_verification");
    getStatus.mockResolvedValueOnce(firstStatus).mockResolvedValueOnce(refreshedStatus);
    getPaymentContext.mockResolvedValueOnce(firstPayment).mockResolvedValueOnce(refreshedPayment);

    await loadPublicStatusPageData("public-token");
    const refreshed = await loadPublicStatusPageData("public-token");

    expect(getStatus).toHaveBeenCalledTimes(2);
    expect(getPaymentContext).toHaveBeenCalledTimes(2);
    expect(refreshed).toEqual({ status: refreshedStatus, paymentContext: refreshedPayment });
  });

  it("shows verified facts on a revisit after payment changes from pending", async () => {
    const pendingStatus = registration("submitted");
    const verifiedStatus = registration("approved");
    getStatus.mockResolvedValueOnce(pendingStatus).mockResolvedValueOnce(verifiedStatus);
    getPaymentContext
      .mockResolvedValueOnce(paymentContext("submitted"))
      .mockResolvedValueOnce(paymentContext("approved"));

    const first = await loadPublicStatusPageData("public-token");
    const revisited = await loadPublicStatusPageData("public-token");

    expect(first.status?.paymentStatus).toBe("submitted");
    expect(revisited.status?.paymentStatus).toBe("approved");
    expect(revisited.paymentContext?.payment?.status).toBe("approved");
  });

  it("returns the invalid-token state without attempting a payment lookup", async () => {
    getStatus.mockResolvedValue(null);

    await expect(loadPublicStatusPageData("invalid-token")).resolves.toEqual({
      status: null,
      paymentContext: null,
    });
    expect(getPaymentContext).not.toHaveBeenCalled();
  });

  it("keeps the loader pending on a slow registration lookup instead of exposing stale content", async () => {
    const lookup = deferred<PublicRegistrationStatus | null>();
    getStatus.mockReturnValue(lookup.promise);
    let resolved = false;
    const load = loadPublicStatusPageData("public-token").then((data) => {
      resolved = true;
      return data;
    });

    expect(resolved).toBe(false);
    expect(getPaymentContext).not.toHaveBeenCalled();
    lookup.resolve(registration("submitted"));
    getPaymentContext.mockResolvedValue(paymentContext("submitted"));

    await expect(load).resolves.toMatchObject({
      status: { paymentStatus: "submitted" },
      paymentContext: { payment: { status: "submitted" } },
    });
  });
});
