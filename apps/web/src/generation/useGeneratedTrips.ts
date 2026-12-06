import type { Generation, Trip } from "@travel-planner/shared";
import { useState, type Dispatch, type SetStateAction } from "react";
import { listTrips } from "../api/api";
import { useT } from "../i18n/preferences";
import type { Toasted } from "../trips/TripCard";
import { useTripGeneration } from "./tripGeneration";

type Deps = {
  // Only an account can generate.
  loggedIn: boolean;
  setTrips: Dispatch<SetStateAction<Trip[] | undefined>>;
  setToast: (toast: Toasted | undefined) => void;
  // Shows another Trip, after the usual question about unsaved changes.
  switchTrip: (tripId: string) => void;
};

// AI generation (PRD §7), followed for the whole page. When it is done, the new Trip opens if the
// Generate dialog is still open; otherwise a toast says it is ready.
export function useGeneratedTrips({ loggedIn, setTrips, setToast, switchTrip }: Deps) {
  const t = useT();
  const generation = useTripGeneration(loggedIn, (finished, watching) => void handleGenerated(finished, watching));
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

  return { generation, retryingGeneration, setRetryingGeneration };
}
