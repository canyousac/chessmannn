import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResponsiveStatusLayouts } from "@/components/registration/public/status/ResponsiveStatusLayouts";

const statusDesignSource = readFileSync(
  "src/components/registration/public/status/RegistrationStatusDesign.jsx",
  "utf8",
);

describe("confirmed registration status responsive render", () => {
  it("uses CSS breakpoints to select one layout from the first server-rendered frame", () => {
    const markup = renderToStaticMarkup(
      <ResponsiveStatusLayouts
        mobile={<main data-layout="mobile">Mobile pass</main>}
        wide={<main data-layout="wide">Desktop pass</main>}
      />,
    );

    expect(markup).toContain('class="relative block min-[640px]:hidden"');
    expect(markup).toContain('class="hidden min-[640px]:block"');
    expect(statusDesignSource).toContain("<ResponsiveStatusLayouts");
    expect(statusDesignSource).toContain('layout={bp === "mobile" ? "desktop" : bp}');
  });
});
