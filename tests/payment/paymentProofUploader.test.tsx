// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, beforeAll } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { PaymentProofUploader } from "@/components/payment/PaymentProofUploader";

beforeAll(() => {
  // jsdom cannot decode images; the uploader's decode check resolves via onload.
  Object.defineProperty(globalThis.Image.prototype, "src", {
    set() {
      setTimeout(() => this.onload?.(new Event("load")));
    },
  });
  Object.defineProperty(globalThis.Image.prototype, "naturalWidth", { get: () => 100 });
  Object.defineProperty(globalThis.Image.prototype, "naturalHeight", { get: () => 100 });
  globalThis.URL.createObjectURL = vi.fn(() => "blob:preview");
  globalThis.URL.revokeObjectURL = vi.fn();
});

afterEach(() => cleanup());

function makeFile(name: string, type: string, size = 1024) {
  const file = new File(["x"], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

function setup() {
  const onSubmit = vi.fn();
  const onSkip = vi.fn();
  render(<PaymentProofUploader busy={false} onSubmit={onSubmit} onSkip={onSkip} />);
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  return { onSubmit, onSkip, input };
}

async function select(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  fireEvent.change(input);
}

describe("PaymentProofUploader (ReUI single-file)", () => {
  it("renders the empty upload state", () => {
    setup();
    expect(screen.getByText("Drag and drop, or click to browse")).toBeTruthy();
    expect(screen.getByText("PNG, JPG, WEBP · Max 5MB")).toBeTruthy();
  });

  it.each([
    ["proof.png", "image/png"],
    ["proof.jpg", "image/jpeg"],
    ["proof.webp", "image/webp"],
  ])("accepts a single %s", async (name, type) => {
    const { input } = setup();
    await select(input, makeFile(name, type));
    await waitFor(() => expect(screen.getByText(name)).toBeTruthy());
    expect(screen.getAllByRole("img").length).toBe(1);
    expect(screen.getByRole("button", { name: "Replace" })).toBeTruthy();
  });

  it("rejects files over 5MB", async () => {
    const { input } = setup();
    await select(input, makeFile("big.png", "image/png", 6 * 1024 * 1024));
    await waitFor(() => expect(screen.getByText("Check your upload")).toBeTruthy());
    expect(screen.queryByText("big.png")).toBeNull();
  });

  it("rejects unsupported file types", async () => {
    const { input } = setup();
    await select(input, makeFile("doc.pdf", "application/pdf"));
    await waitFor(() => expect(screen.getByText("Check your upload")).toBeTruthy());
    expect(screen.queryByText("doc.pdf")).toBeNull();
  });

  it("replaces the first file instead of queueing a second", async () => {
    const { input } = setup();
    await select(input, makeFile("first.png", "image/png"));
    await waitFor(() => expect(screen.getByText("first.png")).toBeTruthy());
    await select(input, makeFile("second.png", "image/png"));
    await waitFor(() => expect(screen.getByText("second.png")).toBeTruthy());
    expect(screen.queryByText("first.png")).toBeNull();
    expect(screen.getAllByRole("img").length).toBe(1);
  });

  it("returns to the empty state on Remove", async () => {
    const { input } = setup();
    await select(input, makeFile("proof.png", "image/png"));
    await waitFor(() => expect(screen.getByText("proof.png")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Remove payment screenshot" }));
    expect(screen.getByText("Drag and drop, or click to browse")).toBeTruthy();
  });

  it("submits the selected proof with transaction id and notes", async () => {
    const { onSubmit, input } = setup();
    const file = makeFile("proof.png", "image/png");
    await select(input, file);
    await waitFor(() => expect(screen.getByText("proof.png")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Transaction ID (optional)"), {
      target: { value: "12345" },
    });
    fireEvent.change(screen.getByLabelText("Notes (optional)"), { target: { value: "paid" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit payment proof" }));
    expect(onSubmit).toHaveBeenCalledWith({ file, utr: "12345", notes: "paid" });
  });

  it("uses theme tokens (no hardcoded light-mode colours) for the drop zone", () => {
    setup();
    const zone = screen.getByRole("button", { name: "Upload payment screenshot" });
    expect(zone.className).toContain("border-muted-foreground/25");
    expect(zone.className).not.toMatch(/bg-white|text-black|bg-gray-\d/);
  });
});
