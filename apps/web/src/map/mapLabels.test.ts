// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { layoutLabels, placeMapLabels, type LabelPin } from "./mapLabels";

const pin = (x: number, y: number, order: number | null, extra: Partial<LabelPin> = {}): LabelPin => ({ x, y, size: 28, label: { width: 100, height: 22 }, hoverOnly: false, selected: false, day: 1, order, ...extra });
const departure = (x: number, y: number) => pin(x, y, null, { hoverOnly: true });
// "right" or "left" for a label that shows; "hidden" with the side it opens to on hover.
const place = (pins: LabelPin[], right = 1000) => layoutLabels(pins, { right }).map((at) => (at.shown ? at.side : `hidden ${at.side}`));

describe("placing map labels", () => {
  it("puts a label right of its pin when nothing is there", () => {
    expect(place([pin(100, 100, 1), pin(100, 300, 2)])).toEqual(["right", "right"]);
  });

  it("moves a label left when another pin is in the way, and hides it when both sides are taken", () => {
    expect(place([pin(300, 100, 1), pin(380, 100, 2)])).toEqual(["left", "right"]);
    expect(place([pin(300, 100, 1), pin(380, 100, 2), pin(220, 100, 3)])[0]).toBe("hidden right");
  });

  it("places Day by Day in their order, then the Backlog, whatever order they are drawn in", () => {
    // Two pins above each other: only one of them can have each side.
    const backlog = pin(300, 100, null, { day: null });
    const second = pin(300, 105, 1, { day: 2 });
    const first = pin(300, 110, 2, { day: 1 });
    expect(place([backlog, second, first])).toEqual(["hidden right", "left", "right"]);
  });

  it("always shows the selected label, placed first, left of its pin when the panel would cover it", () => {
    expect(place([pin(300, 100, 1), pin(300, 105, 2, { selected: true })])).toEqual(["left", "right"]);
    expect(place([pin(550, 100, 1, { selected: true })], 600)).toEqual(["left"]);
    expect(place([pin(300, 100, 1, { selected: true }), pin(380, 100, 2), pin(220, 100, 3)])[0]).toBe("right");
    // Left would be cut off too, so it stays on the right.
    expect(place([pin(100, 100, 1, { selected: true })], 200)).toEqual(["right"]);
  });

  it("does not let an edge of the map cut a label off", () => {
    expect(place([pin(950, 100, 1)])).toEqual(["left"]);
    expect(place([pin(50, 100, 1), departure(130, 100)])[0]).toBe("hidden right");
  });

  it("keeps labels off a departure, whose own opens on hover to the side with room", () => {
    expect(place([pin(300, 100, 1), departure(380, 100)])).toEqual(["left", "hidden right"]);
    expect(place([departure(950, 100)])).toEqual(["hidden left"]);
  });
});

describe("placing the labels of drawn markers", () => {
  const box = (left: number, top: number, width: number, height: number) => () => ({ left, top, width, height }) as DOMRect;

  it("measures them and writes each side, anew on every run", () => {
    const map = document.createElement("div");
    map.getBoundingClientRect = box(0, 0, 600, 400);
    const marker = (x: number, className: string, labelClass: string) => {
      const element = document.createElement("span");
      element.className = `map-pin ${className}`;
      element.innerHTML = `<span class="map-pin-dot"></span><span class="${labelClass}"></span>`;
      element.querySelector<HTMLElement>(".map-pin-dot")!.getBoundingClientRect = box(x - 14, 86, 28, 28);
      Object.defineProperties(element.lastElementChild!, { offsetWidth: { value: 100 }, offsetHeight: { value: 22 } });
      map.append(element);
      return element;
    };
    const day = marker(300, "day", "map-pin-label");
    const from = marker(380, "departure", "map-pin-label hover-only");
    placeMapLabels(map, 0);
    expect([day.dataset.label, from.dataset.label, from.dataset.side]).toEqual(["left", "hidden", "right"]);
    // The panel now covers the right side.
    placeMapLabels(map, 150);
    expect(from.dataset.side).toBe("left");
    expect(map.classList.contains("measuring")).toBe(false);
  });
});
