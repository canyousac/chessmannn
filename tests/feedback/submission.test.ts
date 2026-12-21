import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitFeedbackResponse } from "@/services/feedback/publicFeedback.functions";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/services/events/loadPublicEvent.server", () => ({
  anonClient: () => ({ rpc }),
}));
// Exercise the actual server handler, without the browser RPC transport.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    inputValidator: () => ({ handler: (handler: unknown) => handler }),
  }),
}));

const input = { token: "a".repeat(32), answers: { rating: "🙂", improve: "Need water" } };
const submissionId = "46a9dbbc-5af0-47ba-a330-61164a1d5610";
beforeEach(() => vi.resetAllMocks());

describe("feedback submission confirmation", () => {
  it.each([false, true])("recognizes a stored response when duplicate is %s", async (duplicate) => {
    rpc.mockResolvedValue({ data: { submission_id: submissionId, duplicate }, error: null });
    expect(await submitFeedbackResponse({ data: input })).toEqual({ ok: true, duplicate });
    expect(rpc).toHaveBeenCalledWith("public_submit_feedback", {
      _token: input.token,
      _answers: input.answers,
      _client_token: null,
    });
  });

  it("does not report success without a confirmed submission", async () => {
    rpc.mockResolvedValue({ data: { submission_id: null, duplicate: true }, error: null });
    expect(await submitFeedbackResponse({ data: input })).toMatchObject({ ok: false });
  });

  it("preserves database submission errors", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "Feedback form is closed" } });
    expect(await submitFeedbackResponse({ data: input })).toEqual({
      ok: false,
      error: "Feedback form is closed",
    });
  });
});
