/** Max edge (px) for uploaded organization logos after square cropping. */
export const LOGO_MAX_EDGE = 512;

export const LOGO_ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/svg+xml"];

/**
 * Center-crops a raster image to a square and downscales it to LOGO_MAX_EDGE.
 * SVG files are returned untouched (vector art is already resolution free).
 */
export async function squareCropImage(file: File): Promise<Blob> {
  if (file.type === "image/svg+xml") return file;

  const bitmap = await createImageBitmap(file);
  const edge = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(edge, LOGO_MAX_EDGE);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable in this browser.");
  ctx.drawImage(
    bitmap,
    (bitmap.width - edge) / 2,
    (bitmap.height - edge) / 2,
    edge,
    edge,
    0,
    0,
    size,
    size,
  );
  bitmap.close?.();

  const type = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
  if (!blob) throw new Error("Could not process the image.");
  return blob;
}
