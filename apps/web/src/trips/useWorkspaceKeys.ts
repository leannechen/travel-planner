import {
  adjacentDayId,
  allEvents,
  axisRange,
  DEFAULT_DURATION_MINUTES,
  DEFAULT_START_MINUTE,
  isHoldingArea,
  moveEvent,
  neighbour,
  SNAP_MINUTES,
  type Direction,
  type Event,
  type Trip,
} from "@travel-planner/shared";
import { useEffect, useRef } from "react";
import type { Selection } from "../events/selection";
import type { EventMove } from "./TripCard";

type Deps = {
  // The session ended: the Trip is read-only, so no key changes it.
  expired: boolean;
  // The Trip shown, which the keys work on.
  trip: Trip | undefined;
  selection: Selection | undefined;
  // Selects an Event or a new Event, after the usual question about unsaved changes.
  select: (next: Selection | undefined) => void;
  onNotesShortcut: () => void;
  onShowShortcuts: () => void;
  handleMove: (tripId: string, eventId: string, move: EventMove) => Promise<void>;
  handleDeleteEvent: (tripId: string, event: Event) => Promise<void>;
};

// The page's keyboard shortcuts (PRD §13): choosing, moving, creating and deleting Events, the Notes
// panel and the shortcut sheet.
export function useWorkspaceKeys({ expired, trip: currentTrip, selection, select, onNotesShortcut, onShowShortcuts, handleMove, handleDeleteEvent }: Deps) {
  // Selecting with the arrow keys moves the focus to the card too, without opening the panel's
  // fields, so the next arrow key still works.
  function selectByKey(tripId: string, eventId: string) {
    select({ tripId, eventId, quiet: true });
    setTimeout(() => {
      const element = document.querySelector<HTMLElement>(
        `[data-event-id="${eventId}"]`,
      );
      (element?.matches("button")
        ? element
        : element?.querySelector("button")
      )?.focus();
    }, 0);
  }

  const ARROWS: Record<string, Direction> = {
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
  };

  // Single keys work only when no text field has focus and no dialog is open (PRD §13).
  function handleKey(e: KeyboardEvent) {
    if (e.defaultPrevented || expired) return;
    if (
      e.code === "KeyN" &&
      e.ctrlKey &&
      e.altKey &&
      !e.shiftKey &&
      !e.metaKey
    ) {
      e.preventDefault();
      return onNotesShortcut();
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target instanceof HTMLElement ? e.target : undefined;
    if (
      target?.closest("input, textarea, select, [contenteditable], .notes-panel, .event-panel, .leg-popover") ||
      document.querySelector("dialog[open], .event-panel.expanded")
    )
      return;
    if (e.key === "?") {
      e.preventDefault();
      return onShowShortcuts();
    }
    const trip = currentTrip;
    if (!trip) return;
    const current =
      selection && "eventId" in selection && selection.tripId === trip.id
        ? allEvents(trip).find((ev) => ev.id === selection.eventId)
        : undefined;
    const handled = () => e.preventDefault();

    if (e.key === "Escape") {
      if (selection) select(undefined);
      return;
    }
    if (e.key in ARROWS) {
      const direction = ARROWS[e.key]!;
      if (!e.shiftKey) {
        const next = neighbour(trip, current?.id, direction);
        if (next) {
          handled();
          if (next.id !== current?.id) selectByKey(trip.id, next.id);
        }
        return;
      }
      // Shift+arrow changes the selected Event: its time (up, down) or its Day (left, right).
      if (!current?.dayId || current.kind === "lodging") return;
      handled();
      if (direction === "up" || direction === "down") {
        const range = axisRange(
          trip.days.flatMap((d) =>
            d.events.filter((ev) => ev.kind !== "lodging"),
          ),
        );
        const { startMinute } = moveEvent(
          current,
          direction === "up" ? -SNAP_MINUTES : SNAP_MINUTES,
          range,
        );
        if (startMinute !== current.startMinute)
          void handleMove(trip.id, current.id, { startMinute });
      } else {
        const dayId = adjacentDayId(
          trip,
          current.dayId,
          direction === "left" ? -1 : 1,
        );
        if (dayId) void handleMove(trip.id, current.id, { dayId });
      }
      return;
    }
    if (e.shiftKey) return;
    // Enter on a focused button keeps its own meaning, except on an Event card.
    if (e.key === "Enter") {
      // Only the selected Event's own card is taken over; other buttons keep their click.
      const own = target?.closest("[data-event-id]")?.getAttribute("data-event-id") === current?.id && !target?.closest(".holding-action");
      if (!current || (target?.closest("button, a, summary") && !own)) return;
      handled();
      return document
        .querySelector<HTMLInputElement>('.event-panel [data-field="title"]')
        ?.focus();
    }
    // Holding a key down must not repeat a create or a delete.
    if (e.repeat && (e.key === "Delete" || e.key === "Backspace" || e.code === "KeyN" || e.code === "KeyB")) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      if (!current) return;
      handled();
      return void handleDeleteEvent(trip.id, current);
    }
    if (e.code === "KeyN") {
      // A focused Day header names the Day; else the selection's Day.
      const dayId =
        target?.closest<HTMLElement>(".day-head[data-day-id]")?.dataset.dayId ??
        current?.dayId ??
        (selection &&
        "draft" in selection &&
        !isHoldingArea(selection.draft.dayId)
          ? selection.draft.dayId
          : trip.days[0]?.id);
      if (!dayId) return;
      handled();
      select({
        tripId: trip.id,
        draft: {
          dayId,
          startMinute: DEFAULT_START_MINUTE,
          durationMinutes: DEFAULT_DURATION_MINUTES,
        },
      });
    } else if (e.code === "KeyB") {
      handled();
      select({
        tripId: trip.id,
        draft: {
          dayId: "backlog",
          startMinute: DEFAULT_START_MINUTE,
          durationMinutes: DEFAULT_DURATION_MINUTES,
        },
      });
    }
  }
  const keyHandler = useRef(handleKey);
  keyHandler.current = handleKey;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
