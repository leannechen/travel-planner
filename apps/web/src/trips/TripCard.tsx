import { DragDropProvider } from "@dnd-kit/react";
import { Accessibility } from "@dnd-kit/dom";
import {
  adjacentPairs,
  allEvents,
  axisRange,
  DEFAULT_START_MINUTE,
  MAX_TRIP_DAYS,
  isHoldingArea,
  minuteAtOffset,
  moveBy,
  moveToGap,
  moveEvent,
  planDayDeletion,
  pxToMinutes,
  type CreateLegInput,
  type Day,
  type DayDeletionPlan,
  type Event,
  type HoldingArea,
  type Leg,
  type TravelMode,
  type Todo,
  type Trip,
} from "@travel-planner/shared";
import { CalendarDays, CalendarPlus, ChevronDown, Eye, CircleHelp, Lock, Map as MapIcon, Plus, Settings, Share2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { deleteDay, insertDay, reorderDays, restoreDay } from "../api/api";
import { DayHeader, dayDragId, draggedDayId } from "../timeline/DayHeader";
import { DayMenu } from "../timeline/DayMenu";
import { underPanel, usePanelOverlay, useSelectionInView } from "../events/panelOverlay";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { previewDrop, type DropPreview } from "../timeline/dropPreview";
import { eventConflicts, hoursPlaceIds, useOpeningHours } from "../events/openingHours";
import { dayLabel, formatTripRange, tripStartDate, weekdayKey } from "./tripDates";
import { accessibility, DayTimeline, HourLabels, sensors, type EventTimes } from "../timeline/DayTimeline";
import { PX_PER_HOUR } from "../timeline/timeScale";
import { endGesture } from "../timeline/gesture";
import { HoldingAreas } from "../timeline/HoldingAreas";
import { openLanding, readView, rememberView, type TripView } from "./currentTrip";
import { MapView } from "../map/MapView";
import { LegPopover } from "../legs/LegPopover";
import { LodgingBanners, staysOf } from "../timeline/LodgingBanners";
import { TodosPanel } from "../todos/TodosPanel";
import { useIsPhone } from "../ui/phone";
import { keyOf, tip } from "../ui/shortcuts";
import { usePreferences, useT } from "../i18n/preferences";

// What a move changes: the time, and/or the place (a Day id in `dayId`, or a holding area).
export type EventMove = Partial<Pick<Event, "startMinute" | "durationMinutes" | "dayId" | "holding">>;

type Props = {
  trip: Trip;
  // Opens Trip settings (title, start date, default travel mode, and for the Owner Delete Trip…).
  onOpenSettings: () => void;
  // Leaves for the Landing page, from the logo; without it the logo goes there at once.
  onGoHome?: () => void;
  // Opens the list of Trips, from the Trip title; without it the title is plain text.
  onOpenTripList?: () => void;
  // Opens Share Trip (the Owner's sharing and everyone's Export; an Editor sees only Export).
  onShare?: () => void;
  onDaysChange: (tripId: string, days: Day[], backlog?: Event[]) => void;
  selectedEventId?: string;
  // A new Event being set up in the panel.
  draft?: { dayId: string; startMinute: number; durationMinutes: number; kind?: Event["kind"] };
  onSelectEvent: (eventId: string) => void;
  onCreateAt: (dayId: string, startMinute: number) => void;
  onAddToBacklog: () => void;
  onMove: (eventId: string, move: EventMove) => void;
  onCreateLeg: (input: CreateLegInput) => Promise<Leg>;
  onChangeLegMode: (leg: Leg, mode: TravelMode) => Promise<void>;
  onSetLegDuration: (leg: Leg, durationMinutes: number | null) => Promise<void>;
  onDeleteLeg: (leg: Leg) => Promise<void>;
  // The page shows one toast at a time; a new one replaces the old.
  onToast: (toast: Toasted | undefined) => void;
  notesOpen: boolean;
  onToggleNotes: () => void;
  onShowShortcuts: () => void;
  // Shown at the bottom of the left column (the language and theme switches).
  footer?: ReactNode;
  onAddTodo: (text: string, eventId: string | null) => Promise<void>;
  onToggleTodo: (todo: Todo) => void;
  onDeleteTodo: (todo: Todo) => void;
  // The account spot at the end of the top bar, and what sits under the top bar (login messages).
  account?: ReactNode;
  // Who else has the Trip open, before the account spot.
  collaborators?: ReactNode;
  banner?: ReactNode;
  // The session ended: the Trip stays on screen but nothing in it can be changed.
  readOnly?: boolean;
  // A Viewer, who opened the Trip through its share link (PRD §8): everything is read-only, Events can
  // still be opened, and there are no Archive, Todos, Notes, Share, settings or Day buttons.
  viewer?: boolean;
};

// A toast's action is Undo unless it says otherwise.
export type Toasted = { id: number; message: string; undo?: () => void; actionLabel?: string };

// Where the pointer is, as a drop target: a Day's axis (its id) or a holding area. The Event being
// dragged is skipped, as it is under the pointer itself; beside an axis (above, below) the Day's
// column still counts, so a drag past the end of the axis lands at its edge.
// Only targets inside this Trip (`root`) count, as the page shows several Trips.
export function dropTargetAt(root: HTMLElement, x: number, y: number, draggedId: string): string | undefined {
  // Nothing under the side panel takes a drop.
  if (underPanel(x, y)) return undefined;
  // The pinned hour labels cover what is scrolled under them, so nothing there takes a drop.
  const hours = root.querySelector(".axis-cell")?.getBoundingClientRect();
  const grid = root.querySelector(".days-grid")?.getBoundingClientRect();
  if (hours && grid && x >= hours.left && x < hours.right && y >= grid.top && y <= grid.bottom) return undefined;
  for (const element of document.elementsFromPoint(x, y)) {
    if (element.closest<HTMLElement>("[data-event-id]")?.dataset.eventId === draggedId) continue;
    const target = element.closest<HTMLElement>("[data-drop]");
    if (target && root.contains(target)) return target.dataset.drop;
  }
  for (const timeline of root.querySelectorAll<HTMLElement>(".day-timeline[data-drop]")) {
    const box = timeline.getBoundingClientRect();
    if (x >= box.left && x <= box.right) return timeline.dataset.drop;
  }
  return undefined;
}

// The gap between Days that the pointer is over: 0 before the first Day, N after the last. None
// when the pointer has left the Days, so letting go there moves nothing.
export function dayGapAt(root: HTMLElement, { x, y }: { x: number; y: number }) {
  const grid = root.querySelector(".days-grid")!.getBoundingClientRect();
  if (x < grid.left || x > grid.right || y < grid.top || y > grid.bottom || underPanel(x, y)) return undefined;
  // Days scrolled under the hour labels are out of sight, so the pointer there means the first gap
  // that shows.
  const from = Math.max(x, root.querySelector(".axis-cell")?.getBoundingClientRect().right ?? x);
  return [...root.querySelectorAll(".day-timeline[data-drop]")].filter((timeline) => {
    const box = timeline.getBoundingClientRect();
    return box.left + box.width / 2 < from;
  }).length;
}

export function TripCard({ trip, onOpenSettings, onGoHome, onOpenTripList, onShare, onDaysChange, selectedEventId, draft, onSelectEvent: selectEventProp, onCreateAt: createAtProp, onAddToBacklog: addToBacklogProp, onMove: moveProp, onCreateLeg, onChangeLegMode, onSetLegDuration, onDeleteLeg, onToast, notesOpen, onToggleNotes, onShowShortcuts, footer, onAddTodo, onToggleTodo, onDeleteTodo, account, collaborators, banner, readOnly: readOnlyProp = false, viewer = false }: Props) {
  const t = useT();
  const { language } = usePreferences();
  const readOnly = readOnlyProp || viewer;
  const root = useRef<HTMLElement>(null);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  // Day changes wait for the one before, and do not happen at all in a read-only Trip.
  const locked = busy || readOnly;
  // What opens or changes something does nothing in a read-only Trip.
  const editing = <A extends unknown[]>(fn: (...args: A) => void) => (readOnly ? () => undefined : fn);
  // A Viewer can open an Event to read it.
  const onSelectEvent = viewer ? selectEventProp : editing(selectEventProp);
  const onCreateAt = editing(createAtProp);
  const onAddToBacklog = editing(addToBacklogProp);
  const onMove = editing(moveProp);
  // The Day waiting for the user to confirm its deletion.
  const [pendingDelete, setPendingDelete] = useState<{ day: Day; plan: DayDeletionPlan } | undefined>();
  const setToast = onToast;
  // The area or Day a dragged Event is over.
  const [dropTarget, setDropTarget] = useState<string | undefined>();
  // A Day being dragged by its header, and the gap it would drop into.
  const [dayDrag, setDayDrag] = useState<{ dayId: string; gap: number | undefined } | undefined>();
  // The last Day move, announced to screen readers.
  const [movedDay, setMovedDay] = useState<{ dayId: string; from: number; to: number } | undefined>();
  // Where the dragged Event would land (its time, Day or area), shown on its card.
  const [dropPreview, setDropPreview] = useState<DropPreview | undefined>();

  // Runs one Day change at a time and replaces the Trip's Days with the server's answer.
  async function changeDays(action: () => Promise<Day[]>) {
    if (locked) return;
    setBusy(true);
    setError(undefined);
    // The Days are about to change, so the last deletion can no longer be undone safely.
    setToast(undefined);
    try {
      onDaysChange(trip.id, await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("generic.error"));
    } finally {
      setBusy(false);
    }
  }

  // The control of the moved Day's header that had the focus, to give it back once.
  const refocus = useRef<HTMLElement | undefined>(undefined);
  // Moves a Day to where `order` puts it.
  function moveDay(dayId: string, order: string[]) {
    const from = trip.days.findIndex((d) => d.id === dayId) + 1;
    const to = order.indexOf(dayId) + 1;
    if (from === to || busy) return;
    setMovedDay(undefined);
    const focused = document.activeElement as HTMLElement | null;
    refocus.current = focused?.closest(`.day-head[data-day-id="${dayId}"]`) ? focused : undefined;
    void changeDays(async () => {
      const days = await reorderDays(trip.id, order);
      setMovedDay({ dayId, from, to });
      return days;
    });
  }
  // Moving the header in the page can drop the focus from its handle.
  useEffect(() => {
    // Waits until the new order is drawn.
    if (!movedDay || trip.days.findIndex((d) => d.id === movedDay.dayId) + 1 !== movedDay.to) return;
    if (document.activeElement === document.body) refocus.current?.focus();
    refocus.current = undefined;
  }, [movedDay, trip.days]);

  // An empty Day goes at once; one with Events asks first. Either way the toast offers Undo.
  function requestDelete(day: Day) {
    if (locked) return;
    const plan = planDayDeletion(trip.days, day.id);
    if (plan.moved.length > 0) setPendingDelete({ day, plan });
    else void performDelete(day, plan);
  }

  async function performDelete(day: Day, plan: DayDeletionPlan) {
    if (locked) return;
    setPendingDelete(undefined);
    setToast(undefined);
    setBusy(true);
    setError(undefined);
    // What undo has to put back: the moved Events, and the stays that lost a night.
    const placements = [
      ...plan.moved.map((e) => ({ eventId: e.id, dayId: day.id, nights: e.nights })),
      ...plan.stays.map(({ event, before }) => ({ eventId: event.id, dayId: event.dayId!, nights: before.nights })),
    ];
    try {
      const result = await deleteDay(trip.id, day.id);
      onDaysChange(trip.id, result.days, result.backlog);
      setToast({
        id: Date.now(),
        message:
          plan.moved.length > 0
            ? t("day.deletedMoved", { n: day.position, events: t("count.event", { count: plan.moved.length }) })
            : t("day.deleted", { n: day.position }),
        undo: () => undoDelete(day, placements),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("generic.error"));
    } finally {
      setBusy(false);
    }
  }

  async function undoDelete(day: Day, placements: { eventId: string; dayId: string; nights: number | null }[]) {
    setToast(undefined);
    setBusy(true);
    setError(undefined);
    try {
      const result = await restoreDay(trip.id, { dayId: day.id, position: day.position, placements });
      onDaysChange(trip.id, result.days, result.backlog);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("day.undoFailed"));
    } finally {
      setBusy(false);
    }
  }

  // The Leg popover: the Events it is about and the element it points at. The Leg itself is read
  // from the Trip, so the popover shows the latest answer and goes when the Leg does.
  const [legUi, setLegUi] = useState<{ fromId: string; toId: string; anchor: HTMLElement } | undefined>();
  const legFrom = legUi && allEvents(trip).find((e) => e.id === legUi.fromId);
  const legTo = legUi && allEvents(trip).find((e) => e.id === legUi.toId);
  const legShown = legUi && trip.legs.find((l) => l.fromEventId === legUi.fromId && l.toEventId === legUi.toId);
  const closeLeg = useCallback(() => setLegUi(undefined), []);
  const legDay = legFrom && trip.days.find((d) => d.id === legFrom.dayId);
  const legLost =
    legUi &&
    (!legFrom ||
      !legTo ||
      !legDay ||
      !adjacentPairs(legDay.events.filter((e) => e.kind !== "lodging")).some(([a, b]) => a.id === legFrom.id && b.id === legTo.id));
  useEffect(() => {
    if (legLost) closeLeg();
  }, [legLost, closeLeg]);

  const phone = useIsPhone();
  // A Day added from the menu or the Add Day button is scrolled into view once it is drawn.
  const [addedDayId, setAddedDayId] = useState<string | undefined>();
  useEffect(() => {
    if (!addedDayId) return;
    const head = root.current?.querySelector(`.day-head[data-day-id="${addedDayId}"]`);
    // Not drawn yet: the new Days arrive from the page.
    if (!head && !phone) return;
    // The last Day is shown together with Add Day after it.
    const last = addedDayId === trip.days[trip.days.length - 1]?.id;
    (last ? root.current?.querySelector(".add-day-head") : head)?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
    setAddedDayId(undefined);
  }, [addedDayId, trip.days, phone]);
  // The time-axis view is where Events are edited; the Map View only shows them (PRD §6).
  const [view, setView] = useState<TripView>(readView);
  useEffect(() => rememberView(view), [view]);
  // The side panel lies over the page. The phone's sheet and the Map View need no room made.
  const panelOpen = !phone && !!(selectedEventId || draft);
  const selection = selectedEventId ?? (draft ? `new:${draft.dayId}:${draft.startMinute}` : undefined);
  const covered = usePanelOverlay(root, { open: panelOpen, days: trip.days.length, addDay: !viewer, selection, view: phone ? "phone" : view });
  useSelectionInView(root, phone ? undefined : selection);
  // Phone: one Day at a time, and one of the drawers (Backlog, Archive, Todos) open at most.
  const [dayId, setDayId] = useState(trip.days[0]?.id);
  const [drawer, setDrawer] = useState<"backlog" | "archive" | "todos" | undefined>();
  const shownDay = trip.days.find((d) => d.id === dayId) ?? trip.days[0];
  const selectedDayId = trip.days.find((d) => d.events.some((e) => e.id === selectedEventId))?.id;
  // Selecting an Event (from the Todos, say), or setting up a new one, brings its Day into view.
  const focusDayId = selectedDayId ?? (draft && trip.days.some((d) => d.id === draft.dayId) ? draft.dayId : undefined);
  useEffect(() => {
    if (focusDayId) setDayId(focusDayId);
  }, [focusDayId]);
  // Esc closes the open drawer; marked handled so the page's own Esc (clear the selection) stays out.
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      // A picture shown large over the drawer takes the key first.
      if (e.key !== "Escape" || document.querySelector(".lightbox")) return;
      e.preventDefault();
      setDrawer(undefined);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [drawer]);
  const selectFromDrawer = (eventId: string) => {
    setDrawer(undefined);
    onSelectEvent(eventId);
  };
  const dayIds = trip.days.map((d) => d.id);
  const lastPosition = trip.days.length;
  // One range for every Day, so the Days line up side by side.
  // A stay is drawn as a banner above the axis, not on it.
  const onAxis = (day: Day) => day.events.filter((e) => e.kind !== "lodging");
  const range = axisRange(trip.days.flatMap(onAxis));
  const stays = staysOf(trip.days);
  const events = allEvents(trip);
  // Opening hours of the Events that have them on, for the warning on their cards.
  const startDate = tripStartDate(trip);
  const { hours: openingHours } = useOpeningHours(hoursPlaceIds(trip.days.flatMap(onAxis)));

  const full = trip.days.length >= MAX_TRIP_DAYS;
  const addDay = (position: number) =>
    changeDays(async () => {
      const days = await insertDay(trip.id, position);
      const added = days.find((d) => d.position === position)?.id;
      setAddedDayId(added);
      // The phone shows one Day; this switches it to the new one.
      if (added) setDayId(added);
      return days;
    });

  // Where a dropped Event goes. Within a Day it moves by how far it was dragged; from a holding
  // area onto a Day it starts where the pointer is.
  function drop(event: Event, target: string, pointerY: number, draggedPx: number) {
    if (isHoldingArea(target)) {
      if (event.holding !== target) onMove(event.id, { holding: target });
      return;
    }
    if (event.dayId) {
      const { startMinute } = moveEvent(event, pxToMinutes(draggedPx, PX_PER_HOUR), range);
      if (target !== event.dayId || startMinute !== event.startMinute) onMove(event.id, { dayId: target, startMinute });
      return;
    }
    const top = root.current?.querySelector<HTMLElement>(`.day-timeline[data-drop="${target}"]`)?.getBoundingClientRect().top ?? 0;
    onMove(event.id, { dayId: target, startMinute: minuteAtOffset(pointerY - top, range, PX_PER_HOUR) });
  }

  // Grid: hour labels, a column for each Day, then the Add Day column.
  const shownDays = phone && shownDay ? [shownDay] : trip.days;
  const dayTracks = covered ? `repeat(${trip.days.length}, ${covered.dayWidth}px)` : `repeat(${trip.days.length}, minmax(var(--day-min), 1fr))`;
  const columns = phone ? "var(--hours-w) minmax(0, 1fr)" : `var(--hours-w) ${dayTracks}${viewer ? "" : " var(--add-day-w)"}`;
  const deleting = pendingDelete;

  return (
    <article ref={root} className={["workspace", view === "map" && "map-mode", (selectedEventId || draft) && "has-selection", readOnly && "read-only"].filter(Boolean).join(" ")}>
      <div className="topbar">
        {/* A real link to the root, so it can be opened in a new tab; a plain click stays in the app. */}
        <a
          className="logo"
          href="/"
          aria-label={t("app.home")}
          title={t("app.home")}
          onClick={(e) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            (onGoHome ?? openLanding)();
          }}
        >
          <MapIcon size={18} aria-hidden="true" />
        </a>
        <h2>
          {onOpenTripList ? (
            <button type="button" className="trip-title" aria-haspopup="dialog" title={t("tripList.switch")} onClick={onOpenTripList}>
              {trip.title}
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          ) : (
            <span className="trip-title plain">{trip.title}</span>
          )}
        </h2>
        {!phone && (
          <span className="trip-dates">
            {startDate && `${formatTripRange(startDate, trip.days.length, language)} · `}
            {t("trip.days", { count: trip.days.length })}
          </span>
        )}
        {!viewer && <button type="button" className="ib" disabled={readOnly} title={t("trip.settings")} aria-label={t("trip.settings")} onClick={onOpenSettings}>
          <Settings size={16} aria-hidden="true" />
        </button>}
        {onShare && !viewer && (
          <button type="button" className="ib" disabled={readOnly} title={t("share.button")} aria-label={t("share.button")} onClick={onShare}>
            <Share2 size={16} aria-hidden="true" />
          </button>
        )}
        <div className="view-switch" role="group" aria-label={t("map.switch")}>
          <button type="button" aria-pressed={view === "schedule"} onClick={() => setView("schedule")}>
            <CalendarDays size={15} aria-hidden="true" />
            {t("map.schedule")}
          </button>
          <button type="button" aria-pressed={view === "map"} onClick={() => setView("map")}>
            <MapIcon size={15} aria-hidden="true" />
            {t("map.map")}
          </button>
        </div>
        <span className="spacer" />
        {readOnlyProp && !phone && (
          <span className="read-only-badge">
            <Lock size={12} aria-hidden="true" />
            {t("auth.readOnly")}
          </span>
        )}
        {viewer && (
          <span className="read-only-badge viewer-badge">
            <Eye size={12} aria-hidden="true" />
            {t("viewer.badge")}
          </span>
        )}
        {!viewer && (
          <button type="button" className="btn" aria-pressed={notesOpen} disabled={readOnly} title={tip(t("notes.title"), "notes")} onClick={onToggleNotes}>
          {t("notes.title")} <span className="count">{trip.notes.length}</span>
          <kbd className="kbd" aria-hidden="true">
            {keyOf("notes")}
          </kbd>
        </button>
        )}
        {!viewer && collaborators}
        <button type="button" className="ib" title={tip(t("shortcuts.title"), "help")} aria-label={t("shortcuts.title")} onClick={onShowShortcuts}>
          <CircleHelp size={16} aria-hidden="true" />
        </button>
        {account}
      </div>
      {banner}
      {error && <p role="alert">{error}</p>}
      <p className="visually-hidden" aria-live="polite">
        {movedDay ? t("day.moved", { from: movedDay.from, to: movedDay.to }) : ""}
      </p>
      {phone && view === "schedule" && (
        <nav className="day-tabs" aria-label={t("day.tabs")}>
          {trip.days.map((day) => (
            <button
              key={day.id}
              type="button"
              className={day.id === shownDay?.id ? "day-tab on" : "day-tab"}
              aria-pressed={day.id === shownDay?.id}
              onClick={() => setDayId(day.id)}
            >
              {t("day.title", { n: day.position })}
              {startDate && (
                <>
                  {" "}
                  <small>{dayLabel(startDate, day.position).short}</small>
                </>
              )}
            </button>
          ))}
          <button
            type="button"
            className="day-tab add"
            disabled={locked || full}
            aria-label={t("day.add")}
            title={full ? t("day.limit", { max: MAX_TRIP_DAYS }) : t("day.add")}
            onClick={() => addDay(lastPosition + 1)}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
        </nav>
      )}
      {view === "map" ? (
        <MapView trip={trip} selectedEventId={selectedEventId} panelOpen={panelOpen} onSelectEvent={onSelectEvent} footer={phone ? undefined : footer} />
      ) : (
      <DragDropProvider
        sensors={readOnly ? [] : sensors}
        plugins={(defaults) => [...defaults.filter((p) => p !== Accessibility), accessibility([...events, ...trip.days.map((d) => ({ id: dayDragId(d.id), title: t("day.title", { n: d.position }) }))], t)]}
        onDragMove={(_, manager) => {
          // The library writes the new pointer position after this callback runs, so the state is
          // read a frame later, when it is the one a drop would use. A frame that comes after the
          // drag ended must not bring a cleared preview back.
          requestAnimationFrame(() => {
            const operation = manager.dragOperation;
            if (!operation.status.dragging || !operation.source) return;
            const pointer = operation.position.current;
            const day = draggedDayId(String(operation.source.id));
            if (day) {
              const gap = dayGapAt(root.current!, pointer);
              setDayDrag((current) => (current?.dayId === day && current.gap === gap ? current : { dayId: day, gap }));
              return;
            }
            const target = dropTargetAt(root.current!, pointer.x, pointer.y, String(operation.source.id));
            setDropTarget(target);
            const dragged = events.find((e) => e.id === operation.source?.id);
            const next = dragged?.dayId ? previewDrop(dragged, target, operation.transform.y, range, trip.days) : undefined;
            // Only a changed preview renders again, as moves arrive for every pixel.
            setDropPreview((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
          });
        }}
        onDragEnd={({ operation, canceled }) => {
          endGesture();
          setDropTarget(undefined);
          setDropPreview(undefined);
          setDayDrag(undefined);
          const day = draggedDayId(String(operation.source?.id));
          if (day) {
            const gap = dayGapAt(root.current!, operation.position.current);
            if (!canceled && gap !== undefined) moveDay(day, moveToGap(dayIds, day, gap));
            return;
          }
          const event = events.find((e) => e.id === operation.source?.id);
          if (canceled || !event) return;
          const pointer = operation.position.current;
          const target = dropTargetAt(root.current!, pointer.x, pointer.y, event.id);
          if (target) drop(event, target, pointer.y, operation.transform.y);
        }}
      >
        <div className="trip-layout">
          {(!phone || drawer === "backlog" || drawer === "archive") && (
          <HoldingAreas
            id={phone ? `drawer-${trip.id}` : undefined}
            only={phone ? (drawer as "backlog" | "archive") : undefined}
            backlog={trip.backlog}
            archive={trip.archive}
            selectedEventId={selectedEventId}
            dropTarget={dropTarget}
            onSelectEvent={phone ? selectFromDrawer : onSelectEvent}
            onAddToBacklog={() => {
              setDrawer(undefined);
              onAddToBacklog();
            }}
            readOnly={readOnly}
            viewer={viewer}
            onMoveTo={(eventId, area: HoldingArea) => onMove(eventId, { holding: area })}
            footer={phone ? undefined : footer}
          />
          )}
          <div
            className="days-grid"
            style={{ gridTemplateColumns: columns, marginRight: covered?.overlap }}
            // The hour labels cast a shadow while Days are scrolled under them.
            onScroll={(e) => e.currentTarget.classList.toggle("scrolled", e.currentTarget.scrollLeft > 0)}
          >
            {/* Above the hour labels, which stay put as the Days scroll under them. */}
            <div className="axis-corner top" style={{ gridColumn: 1, gridRow: 1 }} />
            <div className="axis-corner" style={{ gridColumn: 1, gridRow: 2 }} />
            <div className="axis-cell" style={{ gridColumn: 1, gridRow: 3 }}>
              <HourLabels range={range} />
            </div>
            {shownDays.flatMap((day, index) => {
              const dayColumn = 2 + index;
              return [
                <DayHeader
                  key={`head-${day.id}`}
                  dayId={day.id}
                  position={day.position}
                  column={dayColumn}
                  movable={!phone && !viewer}
                  readOnly={readOnly}
                  busy={busy}
                  onMoveBy={(by) => moveDay(day.id, moveBy(dayIds, day.id, by))}
                >
                  <h3>
                    {t("day.title", { n: day.position })}
                    {startDate && !phone && (
                      <>
                        {" "}
                        <small>
                        {dayLabel(startDate, day.position).short}・{t(weekdayKey(dayLabel(startDate, day.position).weekday))}
                        </small>
                      </>
                    )}
                  </h3>
                  {!viewer && (
                    <DayMenu
                      position={day.position}
                      dayCount={lastPosition}
                      full={full}
                      busy={busy}
                      disabled={readOnly}
                      phone={phone}
                      onAddEvent={() => onCreateAt(day.id, DEFAULT_START_MINUTE)}
                      onMove={(by) => moveDay(day.id, moveBy(dayIds, day.id, by))}
                      onInsert={addDay}
                      onDelete={() => requestDelete(day)}
                    />
                  )}
                </DayHeader>,
                <div key={`banners-${day.id}`} className={dayDrag?.dayId === day.id ? "day-source" : undefined} style={{ gridColumn: dayColumn, gridRow: 2 }}>
                  <LodgingBanners
                    position={day.position}
                    stays={stays}
                    selectedEventId={selectedEventId}
                    onSelectEvent={onSelectEvent}
                  />
                </div>,
                <div key={`axis-${day.id}`} className={dayDrag?.dayId === day.id ? "day-source" : undefined} style={{ gridColumn: dayColumn, gridRow: 3 }}>
                  <DayTimeline
                    dayId={day.id}
                    events={onAxis(day)}
                    range={range}
                    selectedEventId={selectedEventId}
                    dropTarget={dropTarget === day.id}
                    dropPreview={dropPreview}
                    // A Lodging is never drawn on the axis, so its draft has no placeholder there.
                    draft={draft?.dayId === day.id && draft.kind !== "lodging" ? draft : undefined}
                    onSelectEvent={onSelectEvent}
                    onChangeTimes={(eventId: string, times: EventTimes) => onMove(eventId, times)}
                    onCreateAt={(startMinute) => onCreateAt(day.id, startMinute)}
                    legs={trip.legs.filter((l) => l.dayId === day.id)}
                    onOpenLeg={(target, anchor) => !readOnly && setLegUi({ fromId: target.from.id, toId: target.to.id, anchor })}
                    openingConflicts={new Set(onAxis(day).filter((e) => eventConflicts(e, day.position, startDate, openingHours)).map((e) => e.id))}
                  />
                </div>,
              ];
            })}
            {!phone && !viewer && (
              <>
                <div className="add-day-head" style={{ gridColumn: 2 + lastPosition, gridRow: 1 }}>
                  {/* aria-disabled keeps it focusable: at 100 Days the reason can be read, and focus stays while a Day is added. */}
                  <button
                    type="button"
                    className="ib add-day"
                    aria-label={t("day.add")}
                    aria-disabled={locked || full || undefined}
                    aria-describedby={full ? `add-day-tip-${trip.id}` : undefined}
                    onClick={() => {
                      if (!locked && !full) addDay(lastPosition + 1);
                    }}
                  >
                    <CalendarPlus size={18} aria-hidden="true" />
                  </button>
                  <span id={`add-day-tip-${trip.id}`} className="add-day-tip" aria-hidden="true">
                    {full ? t("day.limit", { max: MAX_TRIP_DAYS }) : t("day.add")}
                  </span>
                </div>
                <div className="add-day-line" style={{ gridColumn: 2 + lastPosition, gridRow: "2 / 4" }} />
              </>
            )}
            {dayDrag?.gap !== undefined && moveToGap(dayIds, dayDrag.dayId, dayDrag.gap).some((id, i) => id !== dayIds[i]) && (
              // At the left edge of the Day after the gap; after the last Day, at the right edge of that one.
              <div
                className={dayDrag.gap === lastPosition ? "day-insert-line end" : "day-insert-line"}
                style={{ gridColumn: 2 + Math.min(dayDrag.gap, lastPosition - 1), gridRow: "1 / 4" }}
              />
            )}
          </div>
          {!viewer && (!phone || drawer === "todos") && <TodosPanel id={phone ? `drawer-${trip.id}` : undefined} trip={trip} readOnly={readOnly} onSelectEvent={phone ? selectFromDrawer : onSelectEvent} onAdd={onAddTodo} onToggle={onToggleTodo} onDelete={onDeleteTodo} />}
        </div>
      </DragDropProvider>
      )}
      {view === "schedule" && legUi && legFrom && legTo && !legLost && (
        <LegPopover
          anchor={legUi.anchor}
          from={legFrom}
          to={legTo}
          leg={legShown}
          defaultMode={trip.travelMode}
          onCreate={(mode) => onCreateLeg({ fromEventId: legFrom.id, toEventId: legTo.id, mode })}
          onChangeMode={onChangeLegMode}
          onSetDuration={onSetLegDuration}
          onDelete={onDeleteLeg}
          onClose={closeLeg}
        />
      )}
      {phone && (
        <>
          {view === "schedule" && drawer && <div className="drawer-scrim" onClick={() => setDrawer(undefined)} />}
          {view === "schedule" && (
          <nav className="drawer-bar" aria-label={t("drawer.tabs")}>
            {(
              [
                ["backlog", t("area.backlog"), trip.backlog.length],
                ["archive", t("area.archive"), trip.archive.length],
                ["todos", t("todo.panel"), trip.todos.length],
              ] as const
            ).filter(([id]) => !viewer || id === "backlog").map(([id, label, count]) => (
              <button key={id} type="button" aria-expanded={drawer === id} aria-controls={`drawer-${trip.id}`} className={drawer === id ? "on" : undefined} onClick={() => setDrawer(drawer === id ? undefined : id)}>
                <span>
                  {label} <span className="count">{count}</span>
                </span>
              </button>
            ))}
          </nav>
          )}
        </>
      )}
      {deleting && (
        <ConfirmDialog
          title={t("day.deleteTitle", { n: deleting.day.position })}
          confirmLabel={t("day.delete")}
          onConfirm={() => performDelete(deleting.day, deleting.plan)}
          onCancel={() => setPendingDelete(undefined)}
        >
          <p>
            <strong>{t("count.event", { count: deleting.plan.moved.length })}</strong>
            {t("day.willMove")}
          </p>
          <ul>
            <li>{deleting.plan.moved.length === 1 ? t("day.todosKeptOne") : t("day.todosKeptMany")}</li>
            {trip.legs.some((l) => l.dayId === deleting.day.id) && (
              <li>{t("day.legsRemoved", { count: trip.legs.filter((l) => l.dayId === deleting.day.id).length })}</li>
            )}
            {deleting.day.position < lastPosition && (
              <li>
                {t("day.laterMoveUp", { from: deleting.day.position + 1, to: deleting.day.position })}
              </li>
            )}
            {deleting.plan.stays.map(({ event, before, after }) => (
              <li key={event.id}>
                {t("day.losesNight", { title: event.title, before: before.nights ?? 0, after: after.nights ?? 0 })}
              </li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
    </article>
  );
}
