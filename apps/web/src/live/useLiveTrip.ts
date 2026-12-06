import { allEvents, type LivePerson, type Trip } from "@travel-planner/shared";
import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { listTrips, writeActivity } from "../api/api";
import type { AuthStatus } from "../auth/AuthProvider";
import { openLive } from "./live";

// How long an Event changed by someone else stays lit.
const CHANGE_HIGHLIGHT_MS = 4000;

type Deps = {
  // The Trip shown.
  tripId: string | undefined;
  // Who is logged in; undefined while the session has ended.
  session: AuthStatus | undefined;
  // The latest Trips, to compare with what is loaded.
  tripsRef: MutableRefObject<Trip[] | undefined>;
  setTrips: Dispatch<SetStateAction<Trip[] | undefined>>;
  dropStaleLegAnswers: () => void;
  confirmFromServer: (trip: Trip) => void;
};

// Live collaboration (ADR 0003): when someone else changes the open Trip, load it again, and light
// up the Events that differ. Last write wins, so what is loaded simply replaces what was shown.
// Gives who else has the Trip open, and the Events to light up.
export function useLiveTrip({ tripId: currentTripId, session: liveSession, tripsRef, setTrips, dropStaleLegAnswers, confirmFromServer }: Deps) {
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

  return { people, changedIds };
}
