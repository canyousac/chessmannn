// Layout coordinates must ignore Motion transforms throughout folding and reordering.
export function documentTop(element: HTMLElement): number {
  let top = 0;
  let node: HTMLElement | null = element;
  while (node) {
    top += node.offsetTop;
    node = node.offsetParent instanceof HTMLElement ? node.offsetParent : null;
  }
  return top;
}

export function scrollSurface(element: HTMLElement): HTMLElement | Window {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (
      /(auto|scroll)/.test(getComputedStyle(node).overflowY) &&
      node.scrollHeight > node.clientHeight
    )
      return node;
  }
  return window;
}

export function scrollPosition(surface: HTMLElement | Window): number {
  return surface instanceof HTMLElement ? surface.scrollTop : window.scrollY;
}

export function scrollByMeasured(surface: HTMLElement | Window, delta: number): number {
  const before = scrollPosition(surface);
  surface.scrollBy({ top: delta, behavior: "instant" });
  return scrollPosition(surface) - before;
}

export function edgeScrollStep(pointerY: number, top: number, bottom: number): number {
  return pointerY < top + 80 ? -12 : pointerY > bottom - 80 ? 12 : 0;
}

export function fingerOffset(
  pointerY: number,
  initialPointerY: number,
  initialTop: number,
  currentTop: number,
  scrollDelta: number,
): number {
  return pointerY - initialPointerY + initialTop - currentTop + scrollDelta;
}
