import {
  DEFAULT_TRIP_DAYS,
  adjacentDayId,
  allEvents,
  axisRange,
  DEFAULT_DURATION_MINUTES,
  DEFAULT_START_MINUTE,
  isHoldingArea,
  moveEvent,
  keepAdjacentLegs,
  neighbour,
  SNAP_MINUTES,
  type Direction,
  type Areas,
} from "@travel-planner/shared";
import type { CreateTripInput, Day, Event, EventFields, Generation, LivePerson, Trip } from "@travel-planner/shared";
import { Map as MapIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  createTrip,
  getMe,
  listTrips,
  updateTrip,
  deleteTrip,
  exportBackup,
  importBackup,
  writeActivity,
} from "./api/api";
import { AccountMenu, ExpiredBanner, GuestBanner, LoginErrorStrip } from "./auth/AccountMenu";
import { useAuth } from "./auth/AuthProvider";
import { Collaborators } from "./sharing/Collaborators";
import { ChangedEventsContext } from "./live/liveContext";
import { TripIdContext } from "./events/eventImage";
import { openLive } from "./live/live";
import { SharedTripPage, sharedTokenOf } from "./sharing/SharedTripPage";
import { LOGGED_OUT_PARAM } from "./auth/authClient";
import { InvitePage } from "./sharing/InvitePage";
import { Landing } from "./landing/Landing";
import { ShareDialog } from "./sharing/ShareDialog";
import { clearNotice, clearPendingEdits, keepPendingEdits, peekNotice, peekPendingEdits } from "./events/pendingEdits";
import { useIsPhone } from "./ui/phone";
import { useLegs } from "./legs/useLegs";
import { EventPanel } from "./events/EventPanel";
import { RemovalDialog, useRemovalConfirmation } from "./events/removalConfirmation";
import { useEventEditing } from "./events/useEventEditing";
import { TripSettingsDialog, type SettingsChanges } from "./trips/TripSettingsDialog";
import { tripStartDate } from "./trips/tripDates";
import { useUnsavedGuard } from "./events/unsavedGuard";
import { UnsavedDialog } from "./events/UnsavedDialog";
import { NotesPanel } from "./notes/NotesPanel";
import { useNotes } from "./notes/useNotes";
import { useTodos } from "./todos/useTodos";
import { Sidebar } from "./ui/Sidebar";
import { usePreferences, useT } from "./i18n/preferences";
import { ShortcutSheet } from "./ui/ShortcutSheet";
import { Toast } from "./ui/Toast";
import { TitleForm } from "./trips/TitleForm";
import { chooseTrip, hasTripInAddress, isLandingLocation, openLanding, openTrip, readWantedTripId, rememberTripId, wantsTripList } from "./trips/currentTrip";
import { NewTripDialog } from "./trips/NewTripDialog";
import { TripListDialog } from "./trips/TripListDialog";
import { DeleteTripDialog } from "./trips/DeleteTripDialog";
import { backupFileName, saveTextFile } from "./trips/backupFile";
import { useTripGeneration } from "./generation/tripGeneration";
import { TripCard, type Toasted } from "./trips/TripCard";

// `dayId` is a Day id, or "backlog" or "archive" for an Event outside any Day.
type Draft = { dayId: string; startMinute: number; durationMinutes: number; kind?: Event["kind"] };

// What the Event panel shows: an existing Event, or a new Event that is not saved yet.
// `quiet`: chosen with the keyboard, so the panel must not take the focus.
// `restored`: the typed fields kept across a login redirect, for the panel to start with.
type Selection = { tripId: string; eventId: string; quiet?: boolean; restored?: EventFields } | { tripId: string; draft: Draft; restored?: EventFields };

// Where the user is heading when leaving the panel: another selection, or another Trip.
type Heading = Selection | { switchTo: string } | { goHome: true };

const INVITE_PARAM = "invite";
// How long an Event changed by someone else stays lit.
const CHANGE_HIGHLIGHT_MS = 4000;

function leaveInvitation() {
  const url = new URL(window.location.href);
  url.searchParams.delete(INVITE_PARAM);
  window.history.replaceState(null, "", url);
}

// The address Auth0 sends the browser back to; it is replaced by the page the login came from.
function isLoginCallback() {
  const params = new URLSearchParams(window.location.search);
  return params.has("code") && params.has("state");
}

// The root address is the Landing page; a Trip, an invitation, a share link and the login page's
// answer have addresses of their own. Decided when the page opens and when the user goes Back or
// Forward, not on every render: the workspace may leave the root address in place when no Trip is open.
export function App() {
  const t = useT();
  const [landing, setLanding] = useState(isLandingLocation);
  // The toast of the Landing page after Log out; not shown again when the user comes back to the page.
  const [loggedOut, setLoggedOut] = useState(() => new URLSearchParams(window.location.search).has(LOGGED_OUT_PARAM));
  useEffect(() => {
    const onPop = () => setLanding(isLandingLocation());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const auth = useAuth();
  // Back from the login page the address only becomes the page the login started from once the
  // session is known, so the page is decided again then (a login from the Landing page returns to it).
  const loginAnswered = useRef(isLoginCallback());
  useEffect(() => {
    if (!loginAnswered.current || auth.status === "loading") return;
    loginAnswered.current = false;
    setLanding(isLandingLocation());
  }, [auth.status]);
  // An invitation link is open until it was accepted or the user goes to their own Trips. Not read
  // while the login redirect is being finished: the address only becomes the invitation link after.
  const [leftInvite, setLeftInvite] = useState(false);
  const invite = leftInvite ? null : new URLSearchParams(window.location.search).get(INVITE_PARAM);
  const [joined, setJoined] = useState<string | undefined>();
  if (landing) {
    return (
      <Landing
        loggedOut={loggedOut}
        onOpenTrip={(tripId) => {
          openTrip(tripId);
          setLoggedOut(false);
          setLanding(false);
        }}
      />
    );
  }
  if (auth.status === "loading" && isLoginCallback()) return null;
  const shared = sharedTokenOf(window.location.pathname);
  if (shared) return <SharedTripPage token={shared} />;
  if (invite) {
    return (
      <InvitePage
        token={invite}
        onLeave={() => {
          leaveInvitation();
          setLeftInvite(true);
        }}
        onJoined={({ tripId, tripTitle }) => {
          rememberTripId(tripId);
          leaveInvitation();
          setJoined(t("invite.joined", { trip: tripTitle }));
          setLeftInvite(true);
        }}
      />
    );
  }
  return <Workspace joinedMessage={joined} />;
}

function Workspace({ joinedMessage }: { joinedMessage?: string }) {
  const { t, language } = usePreferences();
  const auth = useAuth();
  const phone = useIsPhone();
  // The session ended: the Trip stays on screen, read-only, until the user logs in again.
  const expired = auth.status === "expired";
  // Logged in with nothing to add from a guest session: no Trip is open, the Trip list is.
  const [chooser, setChooser] = useState(false);
  // Edits kept across a login redirect, restored once the Trips are in.
  const [pending, setPending] = useState(peekPendingEdits);
  const [trips, setTrips] = useState<Trip[] | undefined>();
  // The page shows one Trip at a time: the one in the URL or this browser, else the first.
  const [wantedTripId, setWantedTripId] = useState(readWantedTripId);
  const [tripListOpen, setTripListOpen] = useState(wantsTripList);
  const [error, setError] = useState<string | undefined>();
  // Why a drag or resize could not be saved; kept apart from the load error.
  const [saveError, setSaveError] = useState<string | undefined>();
  const [selection, setSelection] = useState<Selection | undefined>();
  const [meId, setMeId] = useState<string | undefined>();
  const [toast, setToast] = useState<Toasted | undefined>(() => (joinedMessage ? { id: Date.now(), message: joinedMessage } : undefined));
  const [sheetOpen, setSheetOpen] = useState(false);
  const dismissToast = useCallback(() => setToast(undefined), []);
  const notes = useNotes({ setTrips, failing, setToast, setSaveError });
  const { notesTripId, closeNotes } = notes;
  // Changes when the user picks something else, so the panel starts fresh. It stays the same when
  // a new Event is saved, so the panel keeps its fields and focus.
  const [panelKey, setPanelKey] = useState(0);
  // The same number, readable from a save that finishes later.
  const panelKeyRef = useRef(0);
  // The latest Trips, for saves that finish later.
  const tripsRef = useRef(trips);
  tripsRef.current = trips;

  useEffect(() => {
    listTrips().then(setTrips, (e: Error) => setError(e.message));
    getMe().then((me) => setMeId(me.id), () => undefined);
  }, []);

  // A login that finishes after the first load failed (the session had ended while away) loads them.
  const loggedIn = auth.status === "user";
  useEffect(() => {
    if (!loggedIn || tripsRef.current !== undefined) return;
    setError(undefined);
    listTrips().then(setTrips, (e: Error) => setError(e.message));
    getMe().then((me) => setMeId(me.id), () => undefined);
  }, [loggedIn]);

  // What failed while the session was ending is no longer true once the user is logged in again.
  useEffect(() => {
    if (!expired) setSaveError(undefined);
  }, [expired]);

  // Back from the login page: Trips of the guest session were added to the account (say so and stay
  // in the Trip), or there was nothing to add and the user lands on the Trip list.
  const { arrival } = auth;
  useEffect(() => {
    if (!arrival) return;
    // The "You joined" message is the news when both apply.
    if (joinedMessage) return;
    if (arrival.merged > 0) setToast({ id: Date.now(), message: t("auth.merged", { count: arrival.merged }) });
    else if (!hasTripInAddress()) {
      setChooser(true);
      setTripListOpen(true);
    }
  }, [arrival]);

  // The page was reloaded because another account logged in under unsaved edits.
  useEffect(() => {
    if (!peekNotice()) return;
    clearNotice();
    setToast({ id: Date.now(), message: t("auth.otherAccount") });
  }, []);

  // Put back the Event panel and what was typed in it when the page left for the login page.
  useEffect(() => {
    if (!pending || !trips) return;
    setPending(undefined);
    clearPendingEdits();
    const trip = trips.find((tr) => tr.id === pending.tripId);
    if (!trip) {
      // Logged in as someone else: those edits belong to a Trip this account does not have.
      setToast({ id: Date.now(), message: t("auth.otherAccount") });
      return;
    }
    setWantedTripId(trip.id);
    if (pending.newEvent) {
      setSelection({ tripId: trip.id, draft: { ...pending.newEvent, kind: pending.fields.kind }, restored: pending.fields });
    } else if (pending.eventId && allEvents(trip).some((e) => e.id === pending.eventId)) {
      setSelection({ tripId: trip.id, eventId: pending.eventId, restored: pending.fields });
    }
  }, [pending, trips]);

  // The Trip whose Share dialog is open.
  const [shareTripId, setShareTripId] = useState<string | undefined>();
  // The Trip whose settings are open, and the one asked about deleting (from its settings).
  const [settingsTripId, setSettingsTripId] = useState<string | undefined>();
  const [deleteTripId, setDeleteTripId] = useState<string | undefined>();

  async function handleSaveSettings(tripId: string, changes: SettingsChanges) {
    const saved = await updateTrip(tripId, changes);
    setTrips((current) => current?.map((trip) => (trip.id === tripId ? { ...trip, title: saved.title, startDate: saved.startDate, travelMode: saved.travelMode } : trip)));
  }

  // Saves the Trip's full backup as a file (PRD §9).
  async function handleExportTrip(tripId: string) {
    const text = await exportBackup(tripId);
    saveTextFile(backupFileName(trips?.find((trip) => trip.id === tripId)?.title ?? ""), text);
  }

  // A new Trip from a backup file; it opens like a Trip just made.
  async function handleImportBackup(file: File) {
    const trip = await importBackup(await file.text(), language);
    setTrips((current) => [trip, ...(current ?? [])]);
    switchTrip(trip.id);
  }

  // The next Trip to show is the first one left; the page's own choice takes care of it.
  async function handleDeleteTrip(tripId: string) {
    await deleteTrip(tripId);
    setTrips((current) => current?.filter((trip) => trip.id !== tripId));
  }

  // AI generation (PRD §7), followed for the whole page. When it is done, the new Trip opens if the
  // Generate dialog is still open; otherwise a toast says it is ready.
  const generation = useTripGeneration(auth.status === "user", (finished, watching) => void handleGenerated(finished, watching));
  // Generate with AI opened from the failure toast's "Try again".
  const [retryingGeneration, setRetryingGeneration] = useState(false);
  async function handleGenerated(finished: Generation, watching: boolean) {
    if (!finished.tripId) {
      // The dialog shows why itself; otherwise the toast offers to try again with the same prompt.
      if (!watching) setToast({ id: Date.now(), message: t("ai.failedToast"), actionLabel: t("ai.tryAgain"), undo: () => setRetryingGeneration(true) });
      return;
    }
    const trip = (await listTrips().catch(() => [])).find((tr) => tr.id === finished.tripId);
    if (!trip) {
      setToast({ id: Date.now(), message: t("ai.readyReload") });
      return;
    }
    setTrips((current) => [trip, ...(current ?? []).filter((tr) => tr.id !== trip.id)]);
    if (watching) switchTrip(trip.id);
    else setToast({ id: Date.now(), message: t("ai.ready", { title: trip.title }), actionLabel: t("ai.open"), undo: () => switchTrip(trip.id) });
  }

  async function handleCreateTrip(input: CreateTripInput) {
    const trip = await createTrip(input);
    setTrips((current) => [trip, ...(current ?? [])]);
    switchTrip(trip.id);
  }

  // Shows another Trip, after the usual question about unsaved changes in the Event panel.
  function switchTrip(tripId: string) {
    setTripListOpen(false);
    if (tripId !== currentTrip?.id) select({ switchTo: tripId });
  }

  // Legs between Events that stop being adjacent go at once; the server decides for good and
  // `refreshLegs` brings its answer (including recalculated durations) afterwards.
  function setTripAreas(tripId: string, change: (areas: Areas) => Areas) {
    setTrips((current) =>
      current?.map((trip) => {
        if (trip.id !== tripId) return trip;
        const changed = { ...trip, ...change(trip) };
        return { ...changed, legs: keepAdjacentLegs(changed.days, changed.legs) };
      }),
    );
  }

  const { refreshLegs, dropStaleLegAnswers, handleCreateLeg, handleChangeLegMode, handleSetLegDuration, handleDeleteLeg } = useLegs(setTrips);

  const { setTripTodos, handleAddTodo, handleToggleTodo, handleDeleteTodo } = useTodos({ setTrips, failing });

  const { removal, confirmRemoval, answerRemoval } = useRemovalConfirmation(meId);

  async function apply(next: Heading | undefined) {
    if (next && "goHome" in next) {
      // Leaving for the Landing page: open Notes save first, and a failed save keeps the user here.
      if (!(await notes.closeOpenNotes())) return;
      openLanding();
      return;
    }
    if (next && "switchTo" in next) {
      // Notes of the Trip being left close first, saving what is typed. A failed save keeps them
      // open, and the Trip stays.
      if (!(await notes.closeOpenNotes())) return;
      setWantedTripId(next.switchTo);
      setChooser(false);
      setSelection(undefined);
    } else {
      setSelection(next);
    }
    panelKeyRef.current += 1;
    setPanelKey(panelKeyRef.current);
  }
  const guard = useUnsavedGuard<Heading>(apply);
  const { panelApi, select } = guard;

  const {
    confirmFromServer,
    handleCreateEvent,
    handleUpdateEvent,
    handleTurnOnHours,
    handleTurnOffHours,
    handleChangeImage,
    handleDeleteEvent,
    handleMove,
  } = useEventEditing({
    tripsRef,
    setTripAreas,
    setTripTodos,
    refreshLegs,
    confirmRemoval,
    setToast,
    setSaveError,
    panelKeyRef,
    followEvent: (tripId, eventId) => setSelection({ tripId, eventId }),
    closeEvent: (eventId) => {
      if (selection && "eventId" in selection && selection.eventId === eventId) select(undefined, true);
    },
  });

  // Logs in again after the session ended, in a popup so the Trip and the open Event panel stay as
  // they are. Resolves true when the same account is logged in again and edits can be saved. If the
  // browser blocks the popup, what is typed in the panel is kept in sessionStorage and the page goes
  // to the login page; it is restored when the page comes back.
  async function relogin(typed?: EventFields): Promise<boolean> {
    const outcome = await auth.loginInPlace();
    if (outcome === "same") return true;
    if (outcome === "blocked") {
      // An open Notes panel saves itself; when it cannot (the session has ended), a redirect would
      // lose its text, so stay and say so.
      if (!(await notes.closeOpenNotes())) {
        setToast({ id: Date.now(), message: t("auth.notesUnsaved") });
        return false;
      }
      const fields = typed ?? (panelApi.current?.isDirty() ? panelApi.current.fields() : undefined);
      if (fields && selection) {
        keepPendingEdits({
          tripId: selection.tripId,
          eventId: "eventId" in selection ? selection.eventId : undefined,
          newEvent: "draft" in selection ? { dayId: selection.draft.dayId, startMinute: selection.draft.startMinute, durationMinutes: selection.draft.durationMinutes } : undefined,
          fields,
        });
      }
      await auth.login();
    }
    return false;
  }

  // The server's answer after a Day change; the Backlog comes along when the change moves Events.
  function handleDaysChange(tripId: string, newDays: Day[], backlog?: Event[]) {
    setTripAreas(tripId, (areas) => ({ ...areas, days: newDays, backlog: backlog ?? areas.backlog }));
    void refreshLegs(tripId);
    // A new Event set up on a Day that no longer exists cannot be saved.
    const draftDay = selection && "draft" in selection ? selection.draft.dayId : undefined;
    if (selection?.tripId === tripId && draftDay && !isHoldingArea(draftDay) && !newDays.some((d) => d.id === draftDay)) {
      select(undefined, true);
    }
  }

  // Runs a change, showing its failure as the page's save error and passing it on, so a form can keep
  // what was typed (the Todo and Note handlers).
  async function failing<T>(action: () => Promise<T>): Promise<T> {
    setSaveError(undefined);
    try {
      return await action();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t("generic.error"));
      throw err;
    }
  }

  // The Trip the keyboard works on: the one shown.

  // Ctrl+Alt+N opens or closes the Notes panel from anywhere. (Browsers keep Ctrl+Shift+N, and
  // Alt+Shift switches the input language on Windows.)
  function notesShortcut() {
    if (notesTripId) return void closeNotes.current?.();
    const target = currentTrip;
    if (target) notes.toggleNotes(target.id);
  }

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
      return notesShortcut();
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
      return setSheetOpen(true);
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

  const currentTrip = trips && !chooser ? chooseTrip(trips, wantedTripId) : undefined;
  const currentTripId = currentTrip?.id;

  // Live collaboration (ADR 0003): when someone else changes the open Trip, load it again, and light
  // up the Events that differ. Last write wins, so what is loaded simply replaces what was shown.
  const [people, setPeople] = useState<LivePerson[]>([]);
  const [changedIds, setChangedIds] = useState<ReadonlySet<string>>(new Set());
  const refreshes = useRef(0);
  async function refreshTrip(tripId: string) {
    const mine = ++refreshes.current;
    for (let attempt = 0; attempt < 5; attempt++) {
      // A change of this page's own that was on its way while the Trip was loaded may be missing
      // from it, and would be shown undone; try again once those have finished.
      const before = writeActivity();
      let fresh: Trip | undefined;
      try {
        fresh = (await listTrips()).find((trip) => trip.id === tripId);
      } catch {
        return; // The next change or reconnect loads it again.
      }
      if (mine !== refreshes.current) return;
      const after = writeActivity();
      if (before.pending > 0 || after.pending > 0 || before.finished !== after.finished) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (mine !== refreshes.current) return;
        continue;
      }
      const old = tripsRef.current?.find((trip) => trip.id === tripId);
      // What the server says now is what a failed move goes back to, and an older Legs answer is stale.
      dropStaleLegAnswers();
      if (fresh) confirmFromServer(fresh);
      const seen = new Map(old ? allEvents(old).map((e) => [e.id, JSON.stringify(e)]) : []);
      const changed = fresh ? allEvents(fresh).filter((e) => seen.get(e.id) !== JSON.stringify(e)).map((e) => e.id) : [];
      setTrips((current) => current && (fresh ? current.map((trip) => (trip.id === tripId ? fresh : trip)) : current.filter((trip) => trip.id !== tripId)));
      if (changed.length > 0 && old) {
        setChangedIds((current) => new Set([...current, ...changed]));
        setTimeout(() => setChangedIds((current) => new Set([...current].filter((id) => !changed.includes(id)))), CHANGE_HIGHLIGHT_MS);
      }
      return;
    }
    // This page kept saving: try again once it is quiet, rather than leave the other person's change unseen.
    if (mine === refreshes.current) setTimeout(() => mine === refreshes.current && void refreshTripRef.current(tripId), 1000);
  }
  const refreshTripRef = useRef(refreshTrip);
  refreshTripRef.current = refreshTrip;
  const liveSession = expired ? undefined : auth.status;
  useEffect(() => {
    setPeople([]);
    if (!currentTripId || !liveSession || liveSession === "loading") return;
    const tripId = currentTripId;
    return openLive(tripId, {
      // The first "ready" follows the Trip just loaded; later ones come after a reconnect.
      onReady: () => void refreshTripRef.current(tripId),
      onChanged: () => void refreshTripRef.current(tripId),
      onPresence: setPeople,
      onDenied: () => void refreshTripRef.current(tripId),
    });
  }, [currentTripId, liveSession]);
  const loaded = trips !== undefined;
  useEffect(() => {
    // Once the Trips are loaded, the URL and this browser follow the Trip shown.
    if (loaded) rememberTripId(currentTripId);
  }, [loaded, currentTripId]);

  // The Trip shown, and its part of the selection.
  const trip = currentTrip;
  const mine = trip && selection?.tripId === trip.id ? selection : undefined;

  const selectedTrip = selection && trips?.find((t) => t.id === selection.tripId);
  const selectedEvent =
    selectedTrip && selection && "eventId" in selection
      ? allEvents(selectedTrip).find((e) => e.id === selection.eventId)
      : undefined;

  const account = <AccountMenu onOpenTripList={() => setTripListOpen(true)} onRelogin={() => void relogin()} />;
  // Under the top bar: Auth0's error, the expired session, and (phone) the guest's way to log in.
  const banners = (
    <>
      <LoginErrorStrip />
      <ExpiredBanner onRelogin={() => void relogin()} />
      {phone && <GuestBanner />}
    </>
  );

  return (
    <>
    <main className={selectedTrip ? "has-panel" : undefined}>
      {!trip && banners}
      {trips?.length === 0 && <TitleForm label={t("app.tripTitle")} submitLabel={t("app.createTrip")} onSubmit={(title) => handleCreateTrip({ title, days: DEFAULT_TRIP_DAYS })} />}
      {/* An expired session already has its banner. */}
      {error && !expired && <p role="alert">{error}</p>}
      {saveError && !expired && <p role="alert">{saveError}</p>}
      {trip && (
        <ChangedEventsContext.Provider value={changedIds}>
        <TripIdContext.Provider value={trip.id}>
        <TripCard
          key={trip.id}
          trip={trip}
          account={account}
          collaborators={<Collaborators people={people.filter((person) => person.id !== meId)} />}
          banner={banners}
          readOnly={expired}
          onOpenSettings={() => setSettingsTripId(trip.id)}
          onGoHome={() => select({ goHome: true })}
          onOpenTripList={() => setTripListOpen(true)}
          onShare={() => (auth.status === "guest" ? void auth.login() : setShareTripId(trip.id))}
          onDaysChange={handleDaysChange}
          selectedEventId={mine && "eventId" in mine ? mine.eventId : undefined}
          draft={mine && "draft" in mine ? mine.draft : undefined}
          onMove={(eventId, move) => handleMove(trip.id, eventId, move)}
          onCreateLeg={(input) => handleCreateLeg(trip.id, input)}
          onChangeLegMode={(leg, mode) => handleChangeLegMode(trip.id, leg, mode)}
          onSetLegDuration={(leg, minutes) => handleSetLegDuration(trip.id, leg, minutes)}
          onDeleteLeg={(leg) => handleDeleteLeg(trip.id, leg)}
          onToast={setToast}
          notesOpen={notesTripId === trip.id}
          onToggleNotes={() => notes.toggleNotes(trip.id)}
          onShowShortcuts={() => setSheetOpen(true)}
          footer={<Sidebar onShowShortcuts={() => setSheetOpen(true)} />}
          onAddTodo={(text, eventId) => handleAddTodo(trip.id, text, eventId)}
          onToggleTodo={(todo) => handleToggleTodo(trip.id, todo)}
          onDeleteTodo={(todo) => handleDeleteTodo(trip.id, todo)}
          onSelectEvent={(eventId) => {
            // Clicking the Event that is already open must not reset the panel.
            if (!(mine && "eventId" in mine && mine.eventId === eventId)) select({ tripId: trip.id, eventId });
          }}
          onCreateAt={(dayId, startMinute) =>
            select({
              tripId: trip.id,
              draft: { dayId, startMinute, durationMinutes: DEFAULT_DURATION_MINUTES },
            })
          }
          onAddToBacklog={() =>
            select({
              tripId: trip.id,
              draft: { dayId: "backlog", startMinute: DEFAULT_START_MINUTE, durationMinutes: DEFAULT_DURATION_MINUTES },
            })
          }
        />
        </TripIdContext.Provider>
        </ChangedEventsContext.Provider>
      )}
      {trips?.length === 0 && <p>{t("app.noTrips")}</p>}
      {chooser && trips && trips.length > 0 && (
        <section className="choose-trip">
          <MapIcon size={28} aria-hidden="true" />
          <h2>{t("app.chooseTrip")}</h2>
          <p>{t("app.chooseTripHint")}</p>
          <button type="button" className="btn pri" onClick={() => setTripListOpen(true)}>
            {t("tripList.title")}
          </button>
        </section>
      )}
      {!trip && (
        <div className="standalone-switches">
          {!phone && <Sidebar onShowShortcuts={() => setSheetOpen(true)} />}
          {account}
        </div>
      )}
      {selectedTrip && selection && (selectedEvent || "draft" in selection) && (
        <TripIdContext.Provider value={selectedTrip.id}>
        <EventPanel
          key={panelKey}
          days={selectedTrip.days}
          event={selectedEvent}
          newEvent={"draft" in selection ? selection.draft : undefined}
          onCreate={(input, place) => handleCreateEvent(selectedTrip.id, input, place)}
          onUpdate={(eventId, input) => handleUpdateEvent(selectedTrip.id, eventId, input)}
          onDraftChange={(draft) =>
            setSelection((s) => (s && "draft" in s ? { ...s, draft } : s))
          }
          apiRef={panelApi}
          onClose={(force) => select(undefined, force)}
          todos={selectedEvent ? selectedTrip.todos.filter((t) => t.eventId === selectedEvent.id) : []}
          onAddTodo={(text, eventId) => handleAddTodo(selectedTrip.id, text, eventId)}
          onToggleTodo={(todo) => handleToggleTodo(selectedTrip.id, todo)}
          onDeleteTodo={(todo) => handleDeleteTodo(selectedTrip.id, todo)}
          onDelete={(event) => handleDeleteEvent(selectedTrip.id, event)}
          startDate={tripStartDate(selectedTrip)}
          onOpenTripSettings={() => setSettingsTripId(selectedTrip.id)}
          onTurnOnOpeningHours={(eventId) => handleTurnOnHours(selectedTrip.id, eventId)}
          onRemoveOpeningHours={(eventId) => handleTurnOffHours(selectedTrip.id, eventId)}
          onChangeImage={(eventId, change) => handleChangeImage(selectedTrip.id, eventId, change)}
          quiet={"eventId" in selection && selection.quiet}
          restored={selection.restored}
          onLoginToSave={expired ? (typed) => relogin(typed) : undefined}
        />
        </TripIdContext.Provider>
      )}
      {notesTripId && trips?.some((t) => t.id === notesTripId) && (
        <NotesPanel
          // Another Trip's Notes start fresh.
          key={notesTripId}
          notes={trips.find((t) => t.id === notesTripId)!.notes}
          onAdd={(body) => notes.handleAddNote(notesTripId, body)}
          onUpdate={(noteId, input) => notes.handleUpdateNote(notesTripId, noteId, input)}
          onDelete={(note) => notes.handleDeleteNote(notesTripId, note)}
          tripId={notesTripId}
          onClose={() => notes.setNotesTripId(undefined)}
          closeRef={closeNotes}
        />
      )}
      {settingsTripId && trips?.some((t) => t.id === settingsTripId) && (
        <TripSettingsDialog
          tripTitle={trips.find((t) => t.id === settingsTripId)!.title}
          owner={trips.find((t) => t.id === settingsTripId)!.role === "owner"}
          startDate={tripStartDate(trips.find((t) => t.id === settingsTripId)!)}
          travelMode={trips.find((t) => t.id === settingsTripId)!.travelMode}
          onSave={(changes) => handleSaveSettings(settingsTripId, changes)}
          onDelete={() => setDeleteTripId(settingsTripId)}
          onClose={() => setSettingsTripId(undefined)}
        />
      )}
      {shareTripId && trips?.some((tr) => tr.id === shareTripId) && (
        <ShareDialog
          tripId={shareTripId}
          tripTitle={trips.find((tr) => tr.id === shareTripId)!.title}
          owner={trips.find((tr) => tr.id === shareTripId)!.role === "owner"}
          onExport={() => handleExportTrip(shareTripId)}
          ownerEmail={auth.email}
          onClose={() => setShareTripId(undefined)}
        />
      )}
      {deleteTripId && trips?.some((tr) => tr.id === deleteTripId) && (
        <DeleteTripDialog
          trip={trips.find((tr) => tr.id === deleteTripId)!}
          onCancel={() => setDeleteTripId(undefined)}
          onDelete={async () => {
            await handleDeleteTrip(deleteTripId);
            setDeleteTripId(undefined);
            setSettingsTripId(undefined);
          }}
        />
      )}
      {tripListOpen && trips && (
        <TripListDialog
          readOnly={expired}
          trips={trips}
          currentId={currentTripId}
          onSwitch={switchTrip}
          onCreate={handleCreateTrip}
          generation={auth.status === "user" ? generation : undefined}
          onImport={handleImportBackup}
          onImportLogin={auth.status === "guest" ? () => { setTripListOpen(false); void auth.login(); } : undefined}
          onClose={() => setTripListOpen(false)}
        />
      )}
      {retryingGeneration && auth.status === "user" && (
        <NewTripDialog
          generation={generation}
          initialStep="ai"
          onCancel={() => setRetryingGeneration(false)}
          onCreate={async (input) => {
            await handleCreateTrip(input);
            setRetryingGeneration(false);
          }}
        />
      )}
      {sheetOpen && <ShortcutSheet onClose={() => setSheetOpen(false)} />}
      {guard.asking && (
        <UnsavedDialog busy={guard.busy} onSave={() => void guard.answer(true)} onDiscard={() => void guard.answer(false)} onKeep={guard.keepEditing} />
      )}
      {removal && <RemovalDialog removal={removal} onAnswer={answerRemoval} />}
      {toast && <Toast key={toast.id} message={toast.message} actionLabel={toast.undo ? (toast.actionLabel ?? t("generic.undo")) : undefined} onAction={toast.undo} onDismiss={dismissToast} />}
    </main>
    </>
  );
}
