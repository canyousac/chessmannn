// Public, crawler-facing share image. Serves a public storage image as a
// compact JPEG so WhatsApp (which ignores large og:images) shows the preview.
// Only public objects of this project's own storage are accepted; dimensions
// are kept exactly as stored — the image is re-encoded, never cropped.

import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { isProxyableStorageUrl } from "@/lib/events/share-image";

const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
const PASSTHROUGH_JPEG_BYTES = 300 * 1024;
const JPEG_QUALITY = 82;

const querySchema = z.object({ src: z.string().url().max(2048) });

const CACHE = "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400";

function imageResponse(body: Uint8Array, type: string): Response {
  return new Response(body as unknown as BodyInit, {
    status: 200,
    headers: { "content-type": type, "cache-control": CACHE, "access-control-allow-origin": "*" },
  });
}

async function pngToJpeg(bytes: Uint8Array): Promise<Uint8Array> {
  const [{ decode }, jpeg] = await Promise.all([import("fast-png"), import("jpeg-js")]);
  const png = decode(bytes);
  const { width, height, channels } = png;
  const src = png.data;
  const max = png.depth === 16 ? 65535 : 255;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, p = 0; i < width * height; i++, p += channels) {
    let r: number, g: number, b: number, a: number;
    if (channels >= 3) {
      r = src[p]!;
      g = src[p + 1]!;
      b = src[p + 2]!;
      a = channels === 4 ? src[p + 3]! : max;
    } else {
      r = g = b = src[p]!;
      a = channels === 2 ? src[p + 1]! : max;
    }
    // Composite transparency onto white so logos stay legible.
    const alpha = a / max;
    const o = i * 4;
    rgba[o] = Math.round((r / max) * 255 * alpha + 255 * (1 - alpha));
    rgba[o + 1] = Math.round((g / max) * 255 * alpha + 255 * (1 - alpha));
    rgba[o + 2] = Math.round((b / max) * 255 * alpha + 255 * (1 - alpha));
    rgba[o + 3] = 255;
  }
  const encoded = jpeg.encode({ data: rgba, width, height }, JPEG_QUALITY);
  return new Uint8Array(encoded.data);
}

export const Route = createFileRoute("/api/public/share-image.jpg")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const parsed = querySchema.safeParse({ src: url.searchParams.get("src") });
        const supabaseUrl = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
        if (!parsed.success || !isProxyableStorageUrl(parsed.data.src, supabaseUrl)) {
          return new Response("Not found", { status: 404 });
        }

        // Ask for a classic format so storage does not negotiate WebP/AVIF.
        const upstream = await fetch(parsed.data.src, {
          headers: { accept: "image/png,image/jpeg;q=0.9" },
          redirect: "follow",
        });
        if (!upstream.ok) return new Response("Not found", { status: 404 });
        const type = (upstream.headers.get("content-type") ?? "").split(";")[0]!.trim();
        if (!type.startsWith("image/")) return new Response("Not found", { status: 404 });

        const bytes = new Uint8Array(await upstream.arrayBuffer());
        if (bytes.byteLength > MAX_SOURCE_BYTES) return new Response("Too large", { status: 413 });

        if (type === "image/png") {
          try {
            return imageResponse(await pngToJpeg(bytes), "image/jpeg");
          } catch (error) {
            console.error("share-image: PNG re-encode failed", error);
            return imageResponse(bytes, type);
          }
        }
        if (type === "image/jpeg" && bytes.byteLength <= PASSTHROUGH_JPEG_BYTES) {
          return imageResponse(bytes, type);
        }
        if (type === "image/jpeg") {
          try {
            const jpeg = await import("jpeg-js");
            const decoded = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
            const encoded = jpeg.encode(decoded, JPEG_QUALITY);
            return imageResponse(new Uint8Array(encoded.data), "image/jpeg");
          } catch {
            return imageResponse(bytes, type);
          }
        }
        return imageResponse(bytes, type);
      },
    },
  },
});
