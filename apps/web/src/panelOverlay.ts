import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

// The side Event panel lies over the right edge of the page and moves nothing (design 04). These
// keep what it covers reachable.

// The room kept between a card brought into view and what covers or borders it.
const SPARE_PX = 16;

const sidePanel = () => document.querySelector<HTMLElement>(".event-panel:not(.expanded)");

// Whether the point is under the side panel, where nothing can take a drop. Only its left and top
// edges are checked: it reaches the window's right and bottom ones, as the phone's sheet reaches the
// bottom.
export function underPanel(x: number, y: number): boolean {
  const box = sidePanel()?.getBoundingClientRect();
  return Boolean(box && box.width > 0 && x >= box.left && y >= box.top);
}

// While the panel covers part of the Days grid, the grid ends where the panel starts (nothing seen
// changes) and its columns keep the width they had, so what was covered can be scrolled to, by hand
// or by a drag held near the edge.
export type Covered = { overlap: number; dayWidth: number };

type Layout = {
  // A side panel is open.
  open: boolean;
  days: number;
  // The grid ends in the Add Day column.
  addDay: boolean;
  // Each can replace the panel's element or move what is measured.
  selection: string | undefined;
  view: string;
};

export function usePanelOverlay(root: RefObject<HTMLElement | null>, { open, days, addDay, selection, view }: Layout): Covered | undefined {
  const [covered, setCovered] = useState<Covered | undefined>();

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const page = element.closest<HTMLElement>("main");
    const measure = () => {
      // The panel starts below the top bar and whatever banner is under it.
      const below = element.querySelector<HTMLElement>(".trip-layout, .map-view");
      if (page && below) page.style.setProperty("--panel-top", `${Math.max(0, below.getBoundingClientRect().top)}px`);
      const grid = element.querySelector<HTMLElement>(".days-grid");
      const panel = open ? sidePanel() : null;
      if (!grid || !panel || panel.offsetWidth === 0) return setCovered(undefined);
      // What the grid has given up to the panel already is counted back in.
      const given = parseFloat(grid.style.marginRight) || 0;
      const overlap = Math.max(0, Math.round(grid.getBoundingClientRect().right + given - panel.getBoundingClientRect().left));
      if (overlap === 0) return setCovered(undefined);
      const style = getComputedStyle(grid);
      const size = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
      const shared = (grid.clientWidth + given - size("--hours-w") - (addDay ? size("--add-day-w") : 0)) / days;
      const dayWidth = Math.max(size("--day-min"), shared);
      setCovered((current) => (current?.overlap === overlap && current.dayWidth === dayWidth ? current : { overlap, dayWidth }));
    };
    measure();
    // The panel moves with the page when something above the Trip makes it scroll.
    window.addEventListener("scroll", measure, { passive: true });
    const stop = () => window.removeEventListener("scroll", measure);
    if (typeof ResizeObserver === "undefined") return stop;
    // The window, a collapsed column, the panel expanding, and the page growing (an alert above the
    // Trip moves everything down without resizing it).
    const observer = new ResizeObserver(measure);
    for (const watched of [element.querySelector(".days-grid, .map-view"), page, open ? document.querySelector(".event-panel") : null]) {
      if (watched) observer.observe(watched);
    }
    return () => {
      observer.disconnect();
      stop();
    };
  }, [root, open, days, addDay, selection, view]);

  return covered;
}

// A newly selected card, or the place for a new Event, is scrolled sideways just enough to be clear
// of the hour labels and the panel. Closing the panel scrolls nothing back.
export function useSelectionInView(root: RefObject<HTMLElement | null>, selection: string | undefined) {
  useEffect(() => {
    if (!selection) return;
    // A frame later, when the grid has the room to scroll into.
    const frame = requestAnimationFrame(() => {
      const grid = root.current?.querySelector<HTMLElement>(".days-grid");
      const card = grid?.querySelector<HTMLElement>(".day-timeline .event-card.selected, .day-timeline .new-event");
      const panel = sidePanel();
      if (!grid || !card || !panel) return;
      const box = card.getBoundingClientRect();
      const left = grid.getBoundingClientRect().left + (grid.querySelector<HTMLElement>(".axis-cell")?.offsetWidth ?? 0) + SPARE_PX;
      const right = Math.min(grid.getBoundingClientRect().right, panel.getBoundingClientRect().left) - SPARE_PX;
      // A card wider than the room shows its start.
      const by = box.left < left ? box.left - left : box.right > right ? Math.min(box.right - right, box.left - left) : 0;
      if (by !== 0) grid.scrollBy?.({ left: by, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [selection]);
}
