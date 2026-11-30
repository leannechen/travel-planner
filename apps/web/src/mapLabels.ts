// Where each map marker's name label goes (design 06): right of its pin, else left, else hidden
// until the marker is hovered or focused. A label may not cover a pin or another label, nor be cut
// off at an edge of the map; the selected label shows whatever it covers. No pin moves. Used by both
// map surfaces.

const GAP = 4;
// The ring around a selected pin reaches this far past it (its outline and the outline's offset).
const RING = 5;

// A marker on screen: the pin's center and size, ring included, and its label's size.
export type LabelPin = {
  x: number;
  y: number;
  size: number;
  label: { width: number; height: number };
  // A departure's label shows only on hover or focus, unless selected.
  hoverOnly: boolean;
  selected: boolean;
  // The Day and the place in its order; null for the Backlog.
  day: number | null;
  order: number | null;
};

// The side the label is on, also while it only shows on hover.
export type LabelPlace = { side: "right" | "left"; shown: boolean };

type Box = { left: number; right: number; top: number; bottom: number };

const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// Labels are placed in this order: the selected one, then Day by Day in their order, then the Backlog.
const rank = (pin: LabelPin) => (pin.selected ? -1 : (pin.day ?? 1e6) * 1e4 + (pin.order ?? 0));

// The place of each pin's label, in the order the pins are given. `right` is where the visible map
// ends: the Event panel covers what is past it.
export function layoutLabels(pins: LabelPin[], { right }: { right: number }): LabelPlace[] {
  const taken: Box[] = pins.map(({ x, y, size }) => ({ left: x - size / 2, right: x + size / 2, top: y - size / 2, bottom: y + size / 2 }));
  const places: LabelPlace[] = pins.map(() => ({ side: "right", shown: false }));
  const order = pins.map((_, i) => i).sort((a, b) => rank(pins[a]!) - rank(pins[b]!));
  for (const i of order) {
    const { x, y, size, label, selected, hoverOnly } = pins[i]!;
    const box = (side: "right" | "left"): Box => {
      const left = side === "right" ? x + size / 2 + GAP : x - size / 2 - GAP - label.width;
      return { left, right: left + label.width, top: y - label.height / 2, bottom: y + label.height / 2 };
    };
    const inside = (at: Box) => at.left >= 0 && at.right <= right;
    // Where it opens when it may cover things: right, unless only the left has room.
    const open = !inside(box("right")) && inside(box("left")) ? "left" : "right";
    if (selected) places[i] = { side: open, shown: true };
    else {
      const free = hoverOnly ? undefined : (["right", "left"] as const).find((s) => inside(box(s)) && !taken.some((other) => overlaps(box(s), other)));
      places[i] = { side: free ?? open, shown: free !== undefined };
    }
    if (places[i]!.shown) taken.push(box(places[i]!.side));
  }
  return places;
}

// Measures the markers drawn inside `map` and marks each with where its label goes. `rightInset` is
// the width at the map's right edge that the Event panel covers.
export function placeMapLabels(map: Element, rightInset: number) {
  const bounds = map.getBoundingClientRect();
  const elements = [...map.querySelectorAll<HTMLElement>(".map-pin")];
  // A hovered label is drawn whole; it is measured as it is otherwise.
  map.classList.add("measuring");
  const pins = elements.map((element): LabelPin => {
    const dot = element.querySelector(".map-pin-dot")!.getBoundingClientRect();
    const label = element.querySelector<HTMLElement>(".map-pin-label")!;
    const selected = element.classList.contains("selected");
    return {
      x: dot.left + dot.width / 2 - bounds.left,
      y: dot.top + dot.height / 2 - bounds.top,
      size: dot.width + (selected ? 2 * RING : 0),
      label: { width: label.offsetWidth, height: label.offsetHeight },
      hoverOnly: label.classList.contains("hover-only"),
      selected,
      day: element.dataset.day ? Number(element.dataset.day) : null,
      order: element.dataset.order ? Number(element.dataset.order) : null,
    };
  });
  map.classList.remove("measuring");
  layoutLabels(pins, { right: bounds.width - rightInset }).forEach(({ side, shown }, i) => {
    elements[i]!.dataset.label = shown ? side : "hidden";
    elements[i]!.dataset.side = side;
  });
}
