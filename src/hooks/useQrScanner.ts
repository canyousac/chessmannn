// Phase 6.0 Sprint 2 — camera + QR decode lifecycle (browser only).
//
// The camera is requested only while the scanner is mounted and released on
// unmount. Decoding prefers the native BarcodeDetector and falls back to jsQR
// so Safari/Firefox keep working.

import { useCallback, useEffect, useRef, useState } from "react";

export type ScannerStatus = "idle" | "starting" | "scanning" | "error";

export type ScannerErrorKind = "permission" | "unavailable" | "unsupported" | "unknown";

export const SCANNER_ERROR_MESSAGES: Readonly<Record<ScannerErrorKind, string>> = Object.freeze({
  permission: "Camera permission was denied. Allow camera access in your browser and try again.",
  unavailable: "No camera is available on this device.",
  unsupported: "This browser can't open the camera. Try Chrome, Edge or Safari over HTTPS.",
  unknown: "The camera couldn't be started. Close other apps using it and try again.",
});

interface BarcodeDetectorLike {
  detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]>;
}

type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

const SCAN_INTERVAL_MS = 250;

export interface UseQrScannerOptions {
  active: boolean;
  /** Paused while a result is being reviewed; camera stays warm. */
  paused: boolean;
  onDecode: (payload: string) => void;
}

export interface UseQrScannerResult {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  status: ScannerStatus;
  errorKind: ScannerErrorKind | null;
  retry: () => void;
}

function classifyError(error: unknown): ScannerErrorKind {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "permission";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "unavailable";
  return "unknown";
}

export function useQrScanner({
  active,
  paused,
  onDecode,
}: UseQrScannerOptions): UseQrScannerResult {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pausedRef = useRef(paused);
  const decodeRef = useRef(onDecode);
  const [status, setStatus] = useState<ScannerStatus>("idle");
  const [errorKind, setErrorKind] = useState<ScannerErrorKind | null>(null);
  const [attempt, setAttempt] = useState(0);

  pausedRef.current = paused;
  decodeRef.current = onDecode;

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!active) {
      setStatus("idle");
      setErrorKind(null);
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    const canvas = document.createElement("canvas");

    const stop = () => {
      if (timer !== null) clearInterval(timer);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };

    const start = async () => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setStatus("error");
        setErrorKind("unsupported");
        return;
      }

      setStatus("starting");
      setErrorKind(null);

      let stream: MediaStream;
      try {
        // Permission is requested here — only once the scanner is open.
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
      } catch (error) {
        if (cancelled) return;
        setStatus("error");
        setErrorKind(classifyError(error));
        return;
      }

      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        video.setAttribute("playsinline", "true");
        try {
          await video.play();
        } catch {
          /* autoplay rejection is recoverable — the frame loop still runs */
        }
      }
      if (cancelled) return;
      setStatus("scanning");

      const ctor = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
      const detector = ctor ? new ctor({ formats: ["qr_code"] }) : null;
      let jsQR: typeof import("jsqr").default | null = null;
      if (!detector) {
        jsQR = (await import("jsqr")).default;
      }

      timer = setInterval(() => {
        void (async () => {
          if (cancelled || pausedRef.current) return;
          const element = videoRef.current;
          if (!element || element.readyState < 2) return;

          if (detector) {
            try {
              const codes = await detector.detect(element);
              const value = codes[0]?.rawValue;
              if (value) decodeRef.current(value);
            } catch {
              /* transient decode failure — keep scanning */
            }
            return;
          }

          const width = element.videoWidth;
          const height = element.videoHeight;
          if (width === 0 || height === 0 || !jsQR) return;
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(element, 0, 0, width, height);
          const result = jsQR(ctx.getImageData(0, 0, width, height).data, width, height);
          if (result?.data) decodeRef.current(result.data);
        })();
      }, SCAN_INTERVAL_MS);
    };

    void start();

    return () => {
      cancelled = true;
      stop();
    };
  }, [active, attempt]);

  return { videoRef, status, errorKind, retry };
}
