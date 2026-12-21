import { describe, expect, it } from "vitest";
import { qrCropPixels } from "@/lib/image/qr-crop";

describe("QR image selection", () => {
  it("keeps the selected area in original image pixels", () => {
    expect(qrCropPixels({ x: 20, y: 30, width: 60, height: 40 }, 1000, 2000)).toEqual({
      x: 200,
      y: 600,
      width: 600,
      height: 800,
    });
  });
  it("preserves the complete image when resetting", () => {
    expect(qrCropPixels({ x: 0, y: 0, width: 100, height: 100 }, 600, 1200)).toEqual({
      x: 0,
      y: 0,
      width: 600,
      height: 1200,
    });
  });
  it("bounds the selection to the image", () => {
    expect(qrCropPixels({ x: 90, y: 95, width: 50, height: 30 }, 100, 200)).toEqual({
      x: 90,
      y: 190,
      width: 10,
      height: 10,
    });
  });
});
