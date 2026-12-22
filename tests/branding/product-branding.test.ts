import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { PRODUCT_NAME } from "@/lib/brand";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

describe("product branding", () => {
  it("exposes ChessManager as the centralized product name", () => {
    expect(PRODUCT_NAME).toBe("ChessManager");
  });

  it("shows ChessManager and the product logo on the login page", () => {
    const src = read("src/routes/auth.tsx");
    expect(src).toContain("ChessManagerBrand");
    expect(src).not.toMatch(/Blitzing/);
  });

  it("uses the public discovery ChessManager logo on the public status pass", () => {
    const status = read("src/components/registration/public/status/RegistrationStatusDesign.jsx");
    expect(status).toContain(
      'import { ChessManagerLogo } from "@/components/brand/ChessManagerLogo"',
    );
    expect(status).toContain('<ChessManagerLogo className="h-7 w-auto text-white" />');
    expect(status).toContain('<ChessManagerLogo className="h-6 w-auto text-white" />');
    expect(status).not.toContain("ChessManagerBrand");
    expect(status).toContain('aria-label="Share registration"');
    expect(status).not.toContain('<span className="block h-3 w-3 rounded-sm bg-white" />');
  });

  it("shows the product brand in the shared application shell", () => {
    const sidebar = read("src/components/layout/WorkspaceSidebar.tsx");
    // The sidebar bottom carries the organization identity only — the product
    // lockup (logo + chessmanager.in wordmark) was removed from it.
    expect(sidebar).not.toContain("ChessManagerLogo");
    expect(
      read("src/routes/_authenticated/route.tsx") +
        read("src/components/workspace/WorkspaceShell.tsx"),
    ).toContain("PRODUCT_NAME");
  });

  it("renders the two-line CHESS / MANAGER wordmark with the icon on the left", () => {
    const brand = read("src/components/brand/ChessManagerBrand.tsx");
    expect(brand).toMatch(/>\s*CHESS\s*</);
    expect(brand).toMatch(/>\s*MANAGER\s*</);
    expect(brand).toContain("Montserrat");
    expect(brand).toContain("fontWeight={800}");
    expect(brand).toContain("fontWeight={500}");
    expect(brand).toContain('stroke="currentColor"');
    // Icon precedes the wordmark in the DOM order.
    expect(brand.indexOf("<ProductLogo")).toBeLessThan(brand.indexOf("<ChessManagerWordmark"));
    expect(read("src/routes/__root.tsx")).toContain("Montserrat");
  });

  it("uses the uploaded ChessManager artwork with a fixed aspect ratio", () => {
    const logo = read("src/components/brand/ProductLogo.tsx");
    expect(logo).toContain('viewBox="0 0 104 204"');
    expect(logo).toContain('fill="#FFFFFF"');
    expect(logo).toContain('fill="#000000"');
    expect(read("public/favicon.svg")).toContain('viewBox="0 0 104 204"');
  });

  it("uses ChessManager in route metadata titles", () => {
    for (const file of ["src/routes/__root.tsx", "src/routes/_authenticated/dashboard.tsx"]) {
      expect(read(file)).toContain("ChessManager");
    }
  });

  it("leaves no product-brand 'Blitzing' text in src", () => {
    const offenders = walk(join(process.cwd(), "src")).filter((f) =>
      /Blitzing/.test(readFileSync(f, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("preserves organizer-created and chess-format uses of 'Blitz'", () => {
    expect(read("src/data/registration-icons.ts")).toContain("Blitz Timer");
    expect(read("src/components/playoffs/CreatePlayoffDialog.tsx")).toContain("Blitz tiebreak");
    expect(read("src/lib/events/section-selection.ts")).toContain("Blitz Open");
  });
});
