/**
 * Shared-element tagging for the tournament card → detail morph.
 * On click, the clicked card (and its art, pill, title) receives the
 * view-transition names the detail hero already carries in CSS, so the
 * router's view transition morphs one into the other. Presentation only.
 */
import { applyArtworkThemesFlag, isArtworkThemesEnabled } from "@/lib/features/artwork-themes";
const PARTS: Array<[string, string]> = [
  ["", "tp-dhero"],
  [".tp-art img, .tp-eart img", "tp-art"],
  [".tp-pill, .tp-chip", "tp-pill"],
  [".tp-nm, .tp-en, .tp-rt", "tp-ttl"],
];
const SOURCE = ".tp-card, .tp-row, .tp-ec";
let tagged: HTMLElement[] = [];
/** Card opened from each source page, so Back can morph into the same card. */
const lastOpened = new Map<string, { title: string; kind: string }>();

function clear() {
  tagged.forEach((el) => (el.style.viewTransitionName = ""));
  tagged = [];
}

/** Detail-hero parts that carry fixed view-transition names in CSS. */
const DETAIL_NAMED =
  ".tp-detail .tp-dhero, .tp-detail .tp-hart img, .tp-detail .tp-hr1 .tp-pill, .tp-detail .tp-ht";

/** Tag a card as the morph source/target; a visible detail hero (event page
 *  listing its tournaments) would duplicate the tp-dhero/tp-art/tp-pill/tp-ttl
 *  names and abort the whole transition, so every named hero part is muted
 *  while the card holds the names. */
function tagCard(card: HTMLElement) {
  clear();
  document.querySelectorAll<HTMLElement>(DETAIL_NAMED).forEach((el) => {
    if (card.contains(el)) return;
    el.style.viewTransitionName = "none";
    tagged.push(el);
  });
  for (const [sel, name] of PARTS) {
    const el = sel ? card.querySelector<HTMLElement>(sel) : card;
    if (el) {
      el.style.viewTransitionName = name;
      tagged.push(el);
    }
  }
  window.setTimeout(clear, 1200);
}

export function attachCardViewTransitions(): () => void {
  if (typeof document === "undefined" || !("startViewTransition" in document)) return () => {};
  applyArtworkThemesFlag();
  const onClick = (e: MouseEvent) => {
    if (!isArtworkThemesEnabled()) return;
    const target = e.target as HTMLElement | null;
    // Menus, stars, toggles and grips inside a card must not tag it.
    if (!target || target.closest(".tp-menu, .tp-pop, .tp-ectl, [role='menu'], [aria-haspopup]"))
      return;
    const card = target.closest<HTMLElement>(SOURCE);
    if (!card || card.closest(".tp-detail")) return;
    tagCard(card);
    const title = card.querySelector<HTMLElement>(".tp-nm, .tp-en, .tp-rt")?.textContent?.trim();
    const kind = SOURCE.split(", ").find((c) => card.matches(c)) ?? "";
    if (title) lastOpened.set(window.location.pathname, { title, kind });
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}

/**
 * Scroll + back-morph coordinator (mirrors the reference panel engine).
 * Runs inside the router's view-transition update callback (onRendered), so
 * the new snapshot is taken with the workspace scroller already positioned:
 * opening a detail starts at the top (hero visible → morph), returning to the
 * list restores its saved scroll and tags the matching card so the hero
 * morphs back into it.
 */
type RouterLike = {
  subscribe: (
    event: "onBeforeNavigate" | "onRendered",
    fn: (e: { fromLocation?: { pathname: string }; toLocation: { pathname: string } }) => void,
  ) => () => void;
};
const LIST_RE = /^(\/demo)?\/tournaments\/?$/;
const DETAIL_RE = /^(\/demo)?\/(tournaments\/[^/]+|events\/[^/]+)/;
const EVENT_RE = /^(\/demo)?\/events\/[^/]+/;
const TOURN_RE = /^(\/demo)?\/tournaments\/[^/]+/;
const scroller = () =>
  document.querySelector<HTMLElement>('[data-scroll-restoration-id="workspace-main"]');

export function attachNavigationScroll(router: RouterLike): () => void {
  if (typeof document === "undefined") return () => {};
  const saved = new Map<string, number>();
  const offBefore = router.subscribe("onBeforeNavigate", (e) => {
    const from = e.fromLocation?.pathname;
    const main = scroller();
    if (from && main) saved.set(from, main.scrollTop);
  });
  const offRendered = router.subscribe("onRendered", (e) => {
    const from = e.fromLocation?.pathname ?? "";
    const to = e.toLocation.pathname;
    if (from === to) return;
    const main = scroller();
    if (!main) return;
    const intoEventTournament = TOURN_RE.test(to) && EVENT_RE.test(from);
    const backToEvent = EVENT_RE.test(to) && TOURN_RE.test(from);
    if ((DETAIL_RE.test(to) && !DETAIL_RE.test(from)) || intoEventTournament) {
      main.scrollTop = 0;
    } else if ((LIST_RE.test(to) && DETAIL_RE.test(from)) || backToEvent) {
      main.scrollTop = saved.get(to) ?? 0;
      if (!("startViewTransition" in document)) return;
      // Cards navigate on click (not always anchors), so match by the card
      // remembered when it was opened, falling back to a link to `from`.
      const memo = lastOpened.get(to);
      let card: HTMLElement | null | undefined = memo
        ? Array.from(main.querySelectorAll<HTMLElement>(memo.kind || SOURCE)).find(
            (c) =>
              !c.closest(".tp-detail .tp-dhero") &&
              c.querySelector(".tp-nm, .tp-en, .tp-rt")?.textContent?.trim() === memo.title,
          )
        : null;
      if (!card) {
        const link = Array.from(main.querySelectorAll<HTMLAnchorElement>("a[href]")).find((a) =>
          from.startsWith(new URL(a.href).pathname),
        );
        card = link?.closest<HTMLElement>(SOURCE) ?? link?.querySelector<HTMLElement>(SOURCE);
      }
      if (!card) return;
      tagCard(card);
    }
  });
  return () => {
    offBefore();
    offRendered();
  };
}
