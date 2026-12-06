import {
  allEvents,
  dropEventTodos,
  isHoldingArea,
  keepAdjacentLegs,
  removeEvent,
  upsertEvent,
  type Areas,
  type CreateEventInput,
  type DeletedEvent,
  type Event,
  type Todo,
  type Trip,
  type UpdateEventInput,
} from "@travel-planner/shared";
import { useRef, type MutableRefObject } from "react";
import {
  addEvent,
  addHeldEvent,
  deleteEvent,
  removeEventImage,
  restoreEvent,
  turnOffOpeningHours,
  turnOnOpeningHours,
  updateEvent,
  uploadEventImage,
} from "../api/api";
import { useT } from "../i18n/preferences";
import type { EventMove, Toasted } from "../trips/TripCard";
import { rememberOpeningHours } from "./openingHours";
import type { Removal } from "./removalConfirmation";

const emptyAreas: Areas = { days: [], backlog: [], archive: [] };

type Deps = {
  // The latest Trips, for saves that finish later.
  tripsRef: MutableRefObject<Trip[] | undefined>;
  setTripAreas: (tripId: string, change: (areas: Areas) => Areas) => void;
  setTripTodos: (tripId: string, change: (todos: Todo[]) => Todo[]) => void;
  refreshLegs: (tripId: string) => Promise<void>;
  confirmRemoval: (trip: Trip, event: Event, action: Removal["action"]) => Promise<boolean>;
  setToast: (toast: Toasted | undefined) => void;
  setSaveError: (error: string | undefined) => void;
  // Changes when the user picks something else in the Event panel.
  panelKeyRef: MutableRefObject<number>;
  // Opens a saved Event in the panel.
  followEvent: (tripId: string, eventId: string) => void;
  // Closes the panel if it shows this Event.
  closeEvent: (eventId: string) => void;
};

// Creating, saving, moving and deleting Events: each change is shown at once and the server's answer
// put in its place.
export function useEventEditing({
  tripsRef,
  setTripAreas,
  setTripTodos,
  refreshLegs,
  confirmRemoval,
  setToast,
  setSaveError,
  panelKeyRef,
  followEvent,
  closeEvent,
}: Deps) {
  const t = useT();
  // Saves of one Event can overlap (a drag while the panel is saving). Each save gets a number;
  // only the latest one for an Event may change the screen, so an older answer arriving late
  // cannot undo a newer one. `confirmed` is what the server last said about an Event.
  const saveCounts = useRef(new Map<string, number>());
  const confirmed = useRef(new Map<string, Event>());

  const showArchived = () => setToast({ id: Date.now(), message: t("event.archived") });

  async function handleCreateEvent(tripId: string, input: CreateEventInput, place: string) {
    const panel = panelKeyRef.current;
    const event = isHoldingArea(place) ? await addHeldEvent(tripId, place, input) : await addEvent(tripId, place, input);
    setTripAreas(tripId, (areas) => upsertEvent(areas, event));
    void refreshLegs(tripId);
    // Follow the new Event only if the user is still on the panel that created it.
    if (panelKeyRef.current === panel) followEvent(tripId, event.id);
    return event;
  }

  function beginSave(eventId: string) {
    const n = (saveCounts.current.get(eventId) ?? 0) + 1;
    saveCounts.current.set(eventId, n);
    return n;
  }

  const isLatestSave = (eventId: string, n: number) => saveCounts.current.get(eventId) === n;

  // Puts a saved Event on screen, unless a newer save for it has started since.
  function applySaved(tripId: string, event: Event, n: number) {
    // Archiving deleted the Event's Todos on the server, whichever save is the latest.
    if (event.holding === "archive") setTripTodos(tripId, (todos) => dropEventTodos(todos, event.id));
    if (!isLatestSave(event.id, n)) return;
    confirmed.current.set(event.id, event);
    setTripAreas(tripId, (areas) => upsertEvent(areas, event));
  }

  // A Leg whose duration was entered by hand is not calculated again when only an Event's time changes
  // (ADR 0009), so the user is told to check it: once per save, when the Event keeps its Day and still
  // has such a Leg before or after it.
  function remindManualLegs(tripId: string, before: Event | undefined, after: Event) {
    if (!before || !after.dayId || before.dayId !== after.dayId) return;
    if (before.startMinute === after.startMinute && before.durationMinutes === after.durationMinutes) return;
    // A changed place drops the duration entered by hand, so there is nothing to check.
    if (before.placeId !== after.placeId || before.destinationId !== after.destinationId) return;
    const trip = tripsRef.current?.find((t) => t.id === tripId);
    if (!trip) return;
    const days = trip.days.map((d) => (d.id === after.dayId ? { ...d, events: d.events.map((e) => (e.id === after.id ? after : e)) } : d));
    const kept = keepAdjacentLegs(days, trip.legs);
    if (kept.some((l) => l.manual && (l.fromEventId === after.id || l.toEventId === after.id))) setToast({ id: Date.now(), message: t("leg.manualCheck") });
  }

  async function handleUpdateEvent(tripId: string, eventId: string, input: UpdateEventInput) {
    const trip = tripsRef.current?.find((t) => t.id === tripId);
    const current = trip && allEvents(trip).find((e) => e.id === eventId);
    if (trip && current && input.area === "archive" && current.holding !== "archive") {
      // Declined: nothing is saved, and the panel is handed the Event as it is.
      if (!(await confirmRemoval(trip, current, "archive"))) return current;
    }
    const n = beginSave(eventId);
    const event = await updateEvent(tripId, eventId, input);
    applySaved(tripId, event, n);
    remindManualLegs(tripId, current, event);
    void refreshLegs(tripId);
    if (input.area === "archive" && current?.holding !== "archive") showArchived();
    return event;
  }

  // Puts the opening-hours choice the server answered into the Event as it is on screen now, without
  // the save counter: a slower answer must not drop a newer save of the same Event, nor be dropped by
  // it. Only while the Event still has the place the answer is for.
  function applyOpeningHoursChoice(tripId: string, answer: Event) {
    const patch = (e: Event) => (e.placeId === answer.placeId ? { ...e, openingHoursOn: answer.openingHoursOn } : e);
    setTripAreas(tripId, (areas) => {
      const current = [...areas.days.flatMap((d) => d.events), ...areas.backlog, ...areas.archive].find((e) => e.id === answer.id);
      return current ? upsertEvent(areas, patch(current)) : areas;
    });
    const last = confirmed.current.get(answer.id);
    if (last) confirmed.current.set(answer.id, patch(last));
  }

  // Opening hours are turned on and off at once, apart from the panel's Save.
  async function handleTurnOnHours(tripId: string, eventId: string) {
    const { event, hours } = await turnOnOpeningHours(tripId, eventId);
    // The hours belong to the place the answer's Event has; the server leaves the choice off when the
    // place changed in the meantime.
    if (hours && event.openingHoursOn && event.placeId) rememberOpeningHours(event.placeId, hours);
    applyOpeningHoursChoice(tripId, event);
    return hours && event.openingHoursOn ? ("on" as const) : ("none" as const);
  }

  async function handleTurnOffHours(tripId: string, eventId: string) {
    applyOpeningHoursChoice(tripId, await turnOffOpeningHours(tripId, eventId));
  }

  // Puts the image the server answered into the Event as it is on screen now, without the save
  // counter, for the same reason as the opening-hours choice: it is separate from the other fields.
  function applyImageChange(tripId: string, answer: Event) {
    const patch = (e: Event) => ({ ...e, imageId: answer.imageId });
    setTripAreas(tripId, (areas) => {
      const current = [...areas.days.flatMap((d) => d.events), ...areas.backlog, ...areas.archive].find((e) => e.id === answer.id);
      return current ? upsertEvent(areas, patch(current)) : areas;
    });
    const last = confirmed.current.get(answer.id);
    if (last) confirmed.current.set(answer.id, patch(last));
  }

  // An image is uploaded or removed by the panel's Save, after the other fields are saved.
  async function handleChangeImage(tripId: string, eventId: string, change: { file: File } | "remove") {
    const answer = change === "remove" ? await removeEventImage(tripId, eventId) : await uploadEventImage(tripId, eventId, change.file);
    applyImageChange(tripId, answer);
    return answer;
  }

  const deleting = useRef(new Set<string>());

  async function handleDeleteEvent(tripId: string, event: Event) {
    const trip = tripsRef.current?.find((t) => t.id === tripId);
    // A second press while the first delete is still running does nothing.
    if (!trip || deleting.current.has(event.id)) return;
    deleting.current.add(event.id);
    try {
      await removeConfirmedEvent(trip, event);
    } finally {
      deleting.current.delete(event.id);
    }
  }

  async function removeConfirmedEvent(trip: Trip, event: Event) {
    const tripId = trip.id;
    if (!(await confirmRemoval(trip, event, "delete"))) return;
    setSaveError(undefined);
    // Older saves of this Event still in flight must not put it back on the board.
    beginSave(event.id);
    let deleted: DeletedEvent;
    try {
      deleted = await deleteEvent(tripId, event.id);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t("event.deleteFailed"));
      return;
    }
    setTripAreas(tripId, (areas) => removeEvent(areas, event.id));
    setTripTodos(tripId, (todos) => dropEventTodos(todos, event.id));
    void refreshLegs(tripId);
    closeEvent(event.id);
    setToast({ id: Date.now(), message: t("event.deleted", { title: event.title }), undo: () => undoDeleteEvent(tripId, deleted) });
  }

  async function undoDeleteEvent(tripId: string, deleted: DeletedEvent) {
    setToast(undefined);
    setSaveError(undefined);
    try {
      const event = await restoreEvent(tripId, deleted);
      setTripAreas(tripId, (areas) => upsertEvent(areas, event));
      void refreshLegs(tripId);
      setTripTodos(tripId, (todos) => [...todos, ...deleted.todos]);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t("day.undoFailed"));
    }
  }

  // Changes only where and when an Event is, whatever else changed meanwhile.
  function withMove(areas: Areas, eventId: string, move: EventMove) {
    const event = allEvents(areas).find((e) => e.id === eventId);
    return event ? upsertEvent(areas, { ...event, ...move }) : areas;
  }

  // Dragging, resizing or moving to another area: show the result at once, and put the last saved
  // place and time back if saving fails. The panel follows the Event by itself.
  async function handleMove(tripId: string, eventId: string, move: EventMove) {
    const current = tripsRef.current && allEvents(tripsRef.current.find((t) => t.id === tripId) ?? emptyAreas).find((e) => e.id === eventId);
    if (!current) return;

    // Archiving deletes the Event's Todos, so it asks first when there are any.
    const trip = tripsRef.current?.find((t) => t.id === tripId);
    if (trip && move.holding === "archive" && current.holding !== "archive" && !(await confirmRemoval(trip, current, "archive"))) {
      return;
    }

    if (!confirmed.current.has(eventId)) confirmed.current.set(eventId, current);
    const n = beginSave(eventId);
    setSaveError(undefined);
    // A place is a Day or a holding area, never both: show it whole before the server answers.
    const shown: EventMove = move.holding ? { ...move, dayId: null } : move.dayId ? { ...move, holding: null } : move;
    setTripAreas(tripId, (areas) => withMove(areas, eventId, shown));
    const { dayId, holding, ...times } = move;
    const patch: UpdateEventInput = { ...times, ...(holding ? { area: holding } : dayId ? { dayId } : {}) };
    try {
      const saved = await updateEvent(tripId, eventId, patch);
      // A newer save of the same Event has taken over; it reminds about the Leg itself.
      if (isLatestSave(eventId, n)) remindManualLegs(tripId, current, saved);
      applySaved(tripId, saved, n);
      void refreshLegs(tripId);
      if (move.holding === "archive" && current.holding !== "archive") showArchived();
    } catch (err) {
      // A newer save has taken over; its own result decides what is shown.
      if (!isLatestSave(eventId, n)) return;
      const last = confirmed.current.get(eventId)!;
      setTripAreas(tripId, (areas) =>
        withMove(areas, eventId, {
          startMinute: last.startMinute,
          durationMinutes: last.durationMinutes,
          dayId: last.dayId,
          holding: last.holding,
        }),
      );
      setSaveError(err instanceof Error ? err.message : t("event.moveFailed"));
      // Legs dropped for the move that failed come back.
      void refreshLegs(tripId);
    }
  }

  // What the server says now is what a failed move goes back to.
  function confirmFromServer(trip: Trip) {
    for (const e of allEvents(trip)) confirmed.current.set(e.id, e);
  }

  return {
    confirmFromServer,
    handleCreateEvent,
    handleUpdateEvent,
    handleTurnOnHours,
    handleTurnOffHours,
    handleChangeImage,
    handleDeleteEvent,
    handleMove,
  };
}
