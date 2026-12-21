import { useEffect, useRef } from "react";

/** Keep native demo scrolling; pass boundary gestures to the surrounding homepage. */
export function EmbeddedDemo() {
  const cleanup = useRef<(() => void) | undefined>(undefined);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const connect = () => connectScrolling(iframe);
    connect();
    iframe.addEventListener("load", connect);
    return () => {
      iframe.removeEventListener("load", connect);
      cleanup.current?.();
    };
  }, []);

  const connectScrolling = (iframe: HTMLIFrameElement) => {
    cleanup.current?.();
    const doc = iframe.contentDocument;
    const frameWindow = iframe.contentWindow;
    if (!doc || !frameWindow) return;

    const canScroll = (target: EventTarget | null, delta: number) => {
      let element = target && "nodeType" in target ? (target as Node).parentElement : null;
      if (target && "nodeType" in target && (target as Node).nodeType === 1) {
        element = target as HTMLElement;
      }
      while (element) {
        const overflow = frameWindow.getComputedStyle(element).overflowY;
        if (/auto|scroll/.test(overflow) && element.scrollHeight > element.clientHeight) {
          const remaining = element.scrollHeight - element.clientHeight - element.scrollTop;
          if (delta > 0 ? remaining > 1 : element.scrollTop > 1) return true;
        }
        element = element.parentElement;
      }
      // The demo page itself may scroll at the document level (overflow
      // visible), so check it too before handing the gesture to the homepage.
      const root = doc.scrollingElement;
      if (root && root.scrollHeight > root.clientHeight) {
        const remaining = root.scrollHeight - root.clientHeight - root.scrollTop;
        if (delta > 0 ? remaining > 1 : root.scrollTop > 1) return true;
      }
      return false;
    };

    const forward = (event: WheelEvent | TouchEvent, delta: number) => {
      if (!delta || canScroll(event.target, delta)) return;
      if (event.cancelable) event.preventDefault();
      window.scrollBy({ top: delta, behavior: "instant" });
    };
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? iframe.clientHeight : 1;
      forward(event, event.deltaY * scale);
    };
    let touchY: number | undefined;
    const onTouchStart = (event: TouchEvent) => {
      touchY = event.touches.length === 1 ? event.touches[0]?.clientY : undefined;
    };
    const onTouchMove = (event: TouchEvent) => {
      const nextY = event.touches.length === 1 ? event.touches[0]?.clientY : undefined;
      if (touchY !== undefined && nextY !== undefined) forward(event, touchY - nextY);
      touchY = nextY;
    };
    doc.addEventListener("wheel", onWheel, { passive: false, capture: true });
    doc.addEventListener("touchstart", onTouchStart, { passive: true, capture: true });
    doc.addEventListener("touchmove", onTouchMove, { passive: false, capture: true });
    cleanup.current = () => {
      doc.removeEventListener("wheel", onWheel, true);
      doc.removeEventListener("touchstart", onTouchStart, true);
      doc.removeEventListener("touchmove", onTouchMove, true);
    };
  };

  return (
    <iframe
      ref={iframeRef}
      src="/demo/tournaments/chessmanager-demo?tab=standings"
      title="Interactive ChessManager demo: sample tournament results"
      loading="lazy"
    />
  );
}
