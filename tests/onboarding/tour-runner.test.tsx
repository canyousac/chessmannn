// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TourRunner } from "@/components/onboarding/TourRunner";
import { startTourSession } from "@/lib/onboarding/tour-flow";

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  useRouterState: () => "/tournaments",
}));
vi.mock("@/lib/onboarding/onboarding-store", () => ({
  saveStep: vi.fn().mockResolvedValue(true),
  completeOnboarding: vi.fn().mockResolvedValue(true),
}));
const navigate = vi.fn();

beforeEach(() => {
  window.sessionStorage.clear();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    window.setTimeout(() => callback(performance.now()), 16),
  );
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: () => ({ matches: false }),
  });
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    x: 20,
    y: 20,
    top: 20,
    left: 20,
    bottom: 60,
    right: 140,
    width: 120,
    height: 40,
    toJSON: () => ({}),
  });
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function begin() {
  startTourSession({
    userId: "test",
    audience: "organizer",
    step: 0,
    replay: true,
    slug: null,
    noTournament: false,
  });
  return render(
    <>
      <div data-tour="nav-tournaments">Tournaments</div>
      <div data-tour="create-tournament">New Tournament</div>
      <div data-tour="nav-registrations">Registrations</div>
      <TourRunner />
    </>,
  );
}

describe("tour runner with real driver.js", () => {
  it("advances and goes back without replacing the overlay or skipping on rapid clicks", async () => {
    begin();
    await screen.findByText("Your tournament workspace");
    const overlay = document.querySelector(".driver-overlay");
    const next = screen.getByRole("button", { name: "Next" });
    fireEvent.click(next);
    fireEvent.click(next);
    await screen.findByText("Create a tournament");
    expect(document.querySelector(".driver-overlay")).toBe(overlay);
    expect(screen.getByText("Step 2 of 8")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await screen.findByText("Your tournament workspace");
    expect(screen.getByText("Step 1 of 8")).toBeTruthy();
    expect(document.querySelector(".driver-overlay")).toBe(overlay);
    cleanup();
    await waitFor(() => expect(document.querySelector(".driver-overlay")).toBeNull());
  });

  it("keeps Next and Back working with reduced motion", async () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    begin();
    await screen.findByText("Your tournament workspace");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Create a tournament");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await screen.findByText("Your tournament workspace");
  });
});
