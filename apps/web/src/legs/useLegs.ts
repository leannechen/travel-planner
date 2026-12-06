import type { CreateLegInput, Leg, TravelMode, Trip } from "@travel-planner/shared";
import { useRef, type Dispatch, type SetStateAction } from "react";
import { createLeg, deleteLeg, listLegs, updateLegDuration, updateLegMode } from "../api/api";

// The Legs of the Trips on the page: changed here at once, then reloaded from the server, which
// decides for good (including recalculated durations).
export function useLegs(setTrips: Dispatch<SetStateAction<Trip[] | undefined>>) {
  function setTripLegs(tripId: string, change: (legs: Leg[]) => Leg[]) {
    setTrips((current) => current?.map((trip) => (trip.id === tripId ? { ...trip, legs: change(trip.legs) } : trip)));
  }

  // Only the newest answer counts: a slower, older list must not undo a Leg changed since.
  const legRequests = useRef(0);
  async function refreshLegs(tripId: string) {
    const n = ++legRequests.current;
    try {
      const fresh = await listLegs(tripId);
      if (n === legRequests.current) setTripLegs(tripId, () => fresh);
    } catch {
      // The Legs on screen stay as they are until the next change.
    }
  }

  async function handleCreateLeg(tripId: string, input: CreateLegInput) {
    legRequests.current++;
    const leg = await createLeg(tripId, input);
    setTripLegs(tripId, (legs) => [...legs.filter((l) => l.id !== leg.id), leg]);
    void refreshLegs(tripId);
    return leg;
  }

  async function handleChangeLegMode(tripId: string, leg: Leg, mode: TravelMode) {
    legRequests.current++;
    const changed = await updateLegMode(tripId, leg.id, mode);
    setTripLegs(tripId, (legs) => legs.map((l) => (l.id === changed.id ? changed : l)));
    void refreshLegs(tripId);
  }

  async function handleSetLegDuration(tripId: string, leg: Leg, durationMinutes: number | null) {
    legRequests.current++;
    try {
      const changed = await updateLegDuration(tripId, leg.id, durationMinutes);
      setTripLegs(tripId, (legs) => legs.map((l) => (l.id === changed.id ? changed : l)));
    } finally {
      // Also when it was refused: the Leg may have been calculated in another session meanwhile.
      void refreshLegs(tripId);
    }
  }

  async function handleDeleteLeg(tripId: string, leg: Leg) {
    legRequests.current++;
    await deleteLeg(tripId, leg.id);
    setTripLegs(tripId, (legs) => legs.filter((l) => l.id !== leg.id));
    void refreshLegs(tripId);
  }

  // What was just loaded is newer than any Legs answer still on its way.
  function dropStaleLegAnswers() {
    legRequests.current++;
  }

  return { refreshLegs, dropStaleLegAnswers, handleCreateLeg, handleChangeLegMode, handleSetLegDuration, handleDeleteLeg };
}
