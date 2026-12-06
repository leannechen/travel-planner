// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HoldingAreas } from "./HoldingAreas";
import { makeEvent, renderApp } from "../test/test-helpers";

afterEach(cleanup);

function show(props: Partial<Parameters<typeof HoldingAreas>[0]> = {}) {
  const backlogged = makeEvent({ title: "Nishiki Market", holding: "backlog" });
  const archived = makeEvent({ title: "Tokyo Tower", holding: "archive" });
  renderApp(
    <HoldingAreas backlog={[backlogged]} archive={[archived]} onSelectEvent={vi.fn()} onAddToBacklog={vi.fn()} onMoveTo={vi.fn()} {...props} />,
  );
}

describe("a card in a holding area", () => {
  it("has no button in the Backlog: an Event is scheduled by dragging it", () => {
    show();
    const card = screen.getByText("Nishiki Market").closest("li")!;
    // Only the button that opens the Event.
    expect(within(card).getAllByRole("button")).toHaveLength(1);
  });

  it("can be moved back to the Backlog from the Archive", () => {
    show();
    const card = screen.getByText("Tokyo Tower").closest("li")!;
    expect(within(card).getByRole("button", { name: "Back to Backlog" })).toBeTruthy();
  });
});

describe("adding to the Backlog", () => {
  const button = () => screen.queryByRole("button", { name: "Add to Backlog" }) as HTMLButtonElement | null;

  it("is in the Backlog's body, not in its header next to the collapse button", () => {
    const onAddToBacklog = vi.fn();
    show({ onAddToBacklog });
    expect(button()!.closest("summary")).toBeNull();
    fireEvent.click(button()!);
    expect(onAddToBacklog).toHaveBeenCalledOnce();
    expect(button()!.closest("details")!.open).toBe(true);
  });

  it("is disabled when read-only and absent for a Viewer", () => {
    show({ readOnly: true });
    expect(button()!.disabled).toBe(true);
    cleanup();
    show({ viewer: true });
    expect(button()).toBeNull();
  });
});
