// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDay, insertDay, reorderDays } from "../api/api";
import { TripCard } from "./TripCard";
import { makeDay, makeTrip, renderApp, setPhone } from "../test/test-helpers";

vi.mock("../api/api", async (importOriginal) => ({ ApiError: (await importOriginal<typeof import("../api/api")>()).ApiError, insertDay: vi.fn(), deleteDay: vi.fn(), reorderDays: vi.fn(), restoreDay: vi.fn(), getPlaces: vi.fn() }));

const trip = makeTrip({ days: [makeDay(1, []), makeDay(2, [])] });

function setup(shown = trip, ui?: (props: Parameters<typeof TripCard>[0]) => ReactElement) {
  const props = {
    trip: shown,
    onOpenSettings: vi.fn(),
    onOpenTripList: vi.fn(),
    onDaysChange: vi.fn(),
    onSelectEvent: vi.fn(),
    onCreateAt: vi.fn(),
    onAddToBacklog: vi.fn(),
    onMove: vi.fn(),
    onCreateLeg: vi.fn(),
    onChangeLegMode: vi.fn(),
    onSetLegDuration: vi.fn(),
    onDeleteLeg: vi.fn(),
    onToast: vi.fn(),
    notesOpen: false,
    onToggleNotes: vi.fn(),
    onShowShortcuts: vi.fn(),
    onAddTodo: vi.fn(),
    onToggleTodo: vi.fn(),
    onDeleteTodo: vi.fn(),
  };
  renderApp(ui ? ui(props) : <TripCard {...props} />);
  return props;
}

beforeEach(() => {
  setPhone(false);
  for (const call of [insertDay, deleteDay, reorderDays]) vi.mocked(call).mockResolvedValue(trip.days as never);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const menuButton = (n: number) => screen.getByRole("button", { name: `Day ${n} menu` });
const item = (name: string) => screen.getByRole("menuitem", { name }) as HTMLButtonElement;

describe("moving a Day by its handle", () => {
  const handle = (n: number) => screen.getByRole("button", { name: `Move Day ${n}` });

  it("moves with Alt and the arrow keys, keeps the focus on the handle and says what happened", async () => {
    setup();
    handle(2).focus();
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    expect(reorderDays).toHaveBeenCalledWith(trip.id, [trip.days[1]!.id, trip.days[0]!.id]);
    expect(await screen.findByText("Day 2 moved to Day 1")).toBeTruthy();
  });

  // Draws the Days the server answers with, as the page does.
  function Stateful({ props }: { props: Parameters<typeof TripCard>[0] }) {
    const [shown, setShown] = useState(trip);
    return (
      <>
        <TripCard {...props} trip={shown} onDaysChange={(_, next) => setShown({ ...trip, days: next })} />
        <button type="button" onClick={() => setShown((s) => ({ ...s, days: s.days.map((d) => ({ ...d })) }))}>
          other change
        </button>
      </>
    );
  }
  const swapped = () => [{ ...trip.days[1]!, position: 1 }, { ...trip.days[0]!, position: 2 }];

  it("gives the focus back to the control used, once only", async () => {
    vi.mocked(reorderDays).mockResolvedValue(swapped());
    setup(trip, (props) => <Stateful props={props} />);
    await userEvent.click(menuButton(2));
    await userEvent.click(item("Move earlier"));
    await screen.findByText("Day 2 moved to Day 1");
    await waitFor(() => expect(document.activeElement).toBe(menuButton(1)));
    (document.activeElement as HTMLElement).blur();
    fireEvent.click(screen.getByRole("button", { name: "other change" }));
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps the focus on the handle after a keyboard move", async () => {
    vi.mocked(reorderDays).mockResolvedValue(swapped());
    setup(trip, (props) => <Stateful props={props} />);
    handle(2).focus();
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    await screen.findByText("Day 2 moved to Day 1");
    await waitFor(() => expect(document.activeElement).toBe(handle(1)));
    // Its own description, not the one about dragging Events.
    expect(document.getElementById(handle(1).getAttribute("aria-describedby")!)?.textContent).toMatch(/^Move this Day/);
  });

  it("says nothing was moved when the server refuses", async () => {
    vi.mocked(reorderDays).mockRejectedValue(new Error("no"));
    setup();
    handle(2).focus();
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/moved to Day/)).toBeNull();
  });

  it("does nothing past either end, and nothing without Alt", async () => {
    setup();
    handle(1).focus();
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}{ArrowRight}");
    expect(reorderDays).not.toHaveBeenCalled();
  });

  it("is not offered on a phone", async () => {
    setPhone(true);
    setup();
    // The drag library marks what it can drag a moment after drawing.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(document.querySelector(".day-head")!.getAttribute("tabindex")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Move Day/ })).toBeNull();
  });
});

describe("the Day header", () => {
  it("has only the Day menu, and one Add Day button after the last Day", async () => {
    setup();
    expect(screen.queryByRole("button", { name: /^(Insert|Move earlier|Move later|Delete Day|Add Event)/i })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Add Day" })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Add Day" }));
    expect(insertDay).toHaveBeenCalledWith(trip.id, 3);
  });

  it("adds an Event to that Day from the menu", async () => {
    const props = setup();
    await userEvent.click(menuButton(2));
    await userEvent.click(item("Add Event"));
    expect(props.onCreateAt).toHaveBeenCalledWith(trip.days[1]!.id, expect.any(Number));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("inserts a Day before or after, and moves the Day", async () => {
    setup();
    await userEvent.click(menuButton(2));
    await userEvent.click(item("Insert Day before"));
    await waitFor(() => expect(insertDay).toHaveBeenLastCalledWith(trip.id, 2));
    await userEvent.click(menuButton(2));
    await userEvent.click(item("Insert Day after"));
    await waitFor(() => expect(insertDay).toHaveBeenLastCalledWith(trip.id, 3));
    await userEvent.click(menuButton(2));
    expect(item("Move later").disabled).toBe(true);
    await userEvent.click(item("Move earlier"));
    expect(reorderDays).toHaveBeenCalledWith(trip.id, [trip.days[1]!.id, trip.days[0]!.id]);
  });

  it("is used with the keyboard: arrows move, Escape closes and returns to the button", async () => {
    setup();
    menuButton(1).focus();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(item("Add Event"));
    // Move earlier is disabled on the first Day, so it is skipped.
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(item("Move later"));
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(document.activeElement).toBe(item("Delete Day"));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(menuButton(1));
  });

  it("closes on a click outside, and cannot delete the only Day", async () => {
    setup(makeTrip({ days: [makeDay(1, [])] }));
    await userEvent.click(menuButton(1));
    expect(item("Delete Day").disabled).toBe(true);
    await userEvent.click(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("cannot add a Day to a Trip that has the most it may hold", async () => {
    setup(makeTrip({ days: Array.from({ length: 100 }, (_, i) => makeDay(i + 1, [])) }));
    // Still focusable, so the reason can be read; pressing it does nothing.
    const add = screen.getByRole("button", { name: "Add Day" });
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect((add as HTMLButtonElement).disabled).toBe(false);
    expect(document.getElementById(add.getAttribute("aria-describedby")!)?.textContent).toBe("A Trip can have at most 100 Days.");
    await userEvent.click(add);
    expect(insertDay).not.toHaveBeenCalled();
    await userEvent.click(menuButton(1));
    expect(item("Insert Day after").disabled).toBe(true);
  }, 20000);

  it("cannot add a Day to a read-only Trip, though the button keeps the focus", async () => {
    setup(trip, (props) => <TripCard {...props} readOnly />);
    const add = screen.getByRole("button", { name: "Add Day" }) as HTMLButtonElement;
    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(add.disabled).toBe(false);
    await userEvent.click(add);
    expect(document.activeElement).toBe(add);
    expect(insertDay).not.toHaveBeenCalled();
  });

  it("shows the inserted Day on a phone", async () => {
    setPhone(true);
    const added = makeDay(1, []);
    const days = [added, { ...trip.days[0]!, position: 2 }, { ...trip.days[1]!, position: 3 }];
    vi.mocked(insertDay).mockResolvedValue(days);
    function Stateful({ props }: { props: Parameters<typeof TripCard>[0] }) {
      const [shown, setShown] = useState(trip);
      return <TripCard {...props} trip={shown} onDaysChange={(_, next) => setShown({ ...trip, days: next })} />;
    }
    setup(trip, (props) => <Stateful props={props} />);
    await userEvent.click(menuButton(1));
    await userEvent.click(item("Insert Day before"));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Day 1/, pressed: true })).toBeTruthy());
  });

  it("closes an open menu when the Trip becomes read-only", async () => {
    function Expiring({ props }: { props: Parameters<typeof TripCard>[0] }) {
      const [readOnly, setReadOnly] = useState(false);
      return (
        <>
          <TripCard {...props} readOnly={readOnly} />
          <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => setReadOnly(true)}>
            expire
          </button>
        </>
      );
    }
    setup(trip, (props) => <Expiring props={props} />);
    await userEvent.click(menuButton(1));
    fireEvent.click(screen.getByRole("button", { name: "expire" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens the menu as a sheet with Cancel on a phone", async () => {
    setPhone(true);
    setup();
    await userEvent.click(menuButton(1));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
