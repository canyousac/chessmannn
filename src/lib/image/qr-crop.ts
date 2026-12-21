export interface QrCropArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Convert a percentage selection to bounded source-image pixels. */
export function qrCropPixels(area: QrCropArea, width: number, height: number): QrCropArea {
  const x = Math.min(width - 1, Math.max(0, Math.round((area.x / 100) * width)));
  const y = Math.min(height - 1, Math.max(0, Math.round((area.y / 100) * height)));
  return {
    x,
    y,
    width: Math.max(1, Math.min(width - x, Math.round((area.width / 100) * width))),
    height: Math.max(1, Math.min(height - y, Math.round((area.height / 100) * height))),
  };
}
