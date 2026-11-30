// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePanelOverlay, useSelectionInView } from "./panelOverlay";

const box = (left: number, width: number, top = 57) => () => ({ left, right: left + width, top, bottom: 800, width, height: 800 - top }) as DOMRect;

// A grid from x 264 to 1168 with a 416px panel from x 1024, as in a 1440px window.
type PageProps = { card: number; panel: boolean; viewer?: boolean; expanded?: boolean; draft?: number; onFit?: (overlap?: number, dayWidth?: number) => void; scrollBy: (to: ScrollToOptions) => void };

function Page({ card, panel, viewer = false, expanded = false, draft = 0, onFit, scrollBy }: PageProps) {
  const root = useRef<HTMLDivElement>(null);
  const covered = usePanelOverlay(root, { open: panel, days: 3, addDay: !viewer, selection: `${card}:${draft}`, view: "schedule" });
  useSelectionInView(root, panel ? `event-${card}` : undefined);
  onFit?.(covered?.overlap, covered?.dayWidth);
  const stub = (rect: () => DOMRect, more: object = {}) => (element: HTMLElement | null) => {
    if (element) Object.assign(element, { getBoundingClientRect: rect, ...more });
  };
  return (
    <main>
      <div ref={root}>
        <div className="trip-layout" ref={stub(box(0, 1440))}>
          <div
            className="days-grid"
            style={{ ["--hours-w" as string]: "52px", ["--add-day-w" as string]: "132px", ["--day-min" as string]: "200px", marginRight: covered?.overlap }}
            ref={(element) => {
              // As the browser does, the grid is narrower by what it has given up.
              const given = () => parseFloat(element?.style.marginRight ?? "") || 0;
              stub(() => box(264, 904 - given())(), { scrollBy })(element);
              if (element) Object.defineProperty(element, "clientWidth", { get: () => 904 - given(), configurable: true });
            }}
          >
            <div className="day-timeline" style={{ marginRight: 0 }}>
              <div className="event-card selected" ref={stub(box(card, 240))} />
            </div>
          </div>
        </div>
      </div>
      {panel && (
        <aside
          key={draft}
          className={expanded ? "event-panel expanded" : "event-panel"}
          ref={(element) => {
            stub(box(1024, 416))(element);
            if (element) Object.defineProperty(element, "offsetWidth", { value: 416, configurable: true });
          }}
        />
      )}
    </main>
  );
}

afterEach(cleanup);

describe("what the side panel covers", () => {
  it("becomes room to scroll into, with the columns as wide as before, until the panel closes", () => {
    const fits: (number | undefined)[][] = [];
    const onFit = (overlap?: number, dayWidth?: number) => fits.push([overlap, dayWidth]);
    const { rerender, container } = render(<Page card={400} panel onFit={onFit} scrollBy={vi.fn()} />);
    // (904 - 52 - 132) / 3, the same after the grid has given up the 144px
    expect(fits.at(-1)).toEqual([144, 240]);
    expect((container.querySelector(".days-grid") as HTMLElement).style.marginRight).toBe("144px");
    expect(container.querySelector("main")!.style.getPropertyValue("--panel-top")).toBe("57px");
    rerender(<Page card={400} panel={false} onFit={onFit} scrollBy={vi.fn()} />);
    expect(fits.at(-1)).toEqual([undefined, undefined]);
  });

  it("is nothing while the panel is expanded, also for a panel that replaced another", () => {
    const fits: (number | undefined)[] = [];
    const onFit = (overlap?: number) => fits.push(overlap);
    const { rerender } = render(<Page card={400} panel expanded onFit={onFit} scrollBy={vi.fn()} />);
    expect(fits.at(-1)).toBeUndefined();
    // Another place for a new Event: a new panel, not expanded.
    rerender(<Page card={400} panel draft={1} onFit={onFit} scrollBy={vi.fn()} />);
    expect(fits.at(-1)).toBe(144);
  });

  it("has no Add Day column to allow for in a Viewer's grid", () => {
    const fits: (number | undefined)[][] = [];
    render(<Page card={400} panel viewer onFit={(overlap, dayWidth) => fits.push([overlap, dayWidth])} scrollBy={vi.fn()} />);
    expect(fits.at(-1)).toEqual([144, 284]);
  });

  it("is scrolled out from under, just far enough, for a newly selected card", async () => {
    const scrollBy = vi.fn();
    render(<Page card={900} panel scrollBy={scrollBy} />);
    // The card ends at 1140; it has to end 16px left of the panel.
    await waitFor(() => expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: 1140 - 1008 })));
  });

  it("leaves a card in sight where it is", async () => {
    const scrollBy = vi.fn();
    render(<Page card={400} panel scrollBy={scrollBy} />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(scrollBy).not.toHaveBeenCalled();
  });
});
