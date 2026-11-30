// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { dayGapAt, dropTargetAt } from "./TripCard";

const box = (left: number, width: number) => () => ({ left, right: left + width, top: 0, bottom: 600, width, height: 600 }) as DOMRect;

// A grid from x 100, its hour labels 52px wide, scrolled so that the first Day is mostly under them.
function scrolledGrid() {
  const root = document.createElement("div");
  root.innerHTML = '<div class="days-grid"><div class="axis-cell"></div><ol class="day-timeline" data-drop="day-1"></ol><ol class="day-timeline" data-drop="day-2"></ol></div>';
  root.querySelector(".days-grid")!.getBoundingClientRect = box(100, 600);
  root.querySelector(".axis-cell")!.getBoundingClientRect = box(100, 52);
  const [first, second] = root.querySelectorAll<HTMLElement>(".day-timeline");
  first!.getBoundingClientRect = box(-70, 260);
  second!.getBoundingClientRect = box(190, 260);
  document.elementsFromPoint = () => [first!];
  return root;
}

describe("dragging over the pinned hour labels", () => {
  it("drops nothing on the Day scrolled under them", () => {
    const root = scrolledGrid();
    expect(dropTargetAt(root, 120, 300, "event")).toBeUndefined();
    expect(dropTargetAt(root, 170, 300, "event")).toBe("day-1");
  });

  it("takes a dragged Day to the first gap in sight, not one under them", () => {
    // The first Day's middle, at x 60, is under the labels, so the gap before it is not offered.
    expect(dayGapAt(scrolledGrid(), { x: 40 + 70, y: 300 })).toBe(1);
  });
});
