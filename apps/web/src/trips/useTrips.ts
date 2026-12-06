import { keepAdjacentLegs, type Areas, type CreateTripInput, type Trip } from "@travel-planner/shared";
import { useEffect, useRef, useState } from "react";
import { createTrip, deleteTrip, exportBackup, getMe, importBackup, listTrips, updateTrip } from "../api/api";
import type { Language } from "../i18n/i18n";
import { backupFileName, saveTextFile } from "./backupFile";
import type { SettingsChanges } from "./TripSettingsDialog";

type Deps = {
  loggedIn: boolean;
  // The interface language, in which the places of an imported Trip are looked up.
  language: Language;
  // Shows another Trip, after the usual question about unsaved changes.
  switchTrip: (tripId: string) => void;
};

// The user's Trips, loaded when the page opens (and again after a login when that first load
// failed), and the changes made to whole Trips.
export function useTrips({ loggedIn, language, switchTrip }: Deps) {
  const [trips, setTrips] = useState<Trip[] | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [meId, setMeId] = useState<string | undefined>();
  // The latest Trips, for saves that finish later.
  const tripsRef = useRef(trips);
  tripsRef.current = trips;

  useEffect(() => {
    listTrips().then(setTrips, (e: Error) => setError(e.message));
    getMe().then((me) => setMeId(me.id), () => undefined);
  }, []);

  // A login that finishes after the first load failed (the session had ended while away) loads them.
  useEffect(() => {
    if (!loggedIn || tripsRef.current !== undefined) return;
    setError(undefined);
    listTrips().then(setTrips, (e: Error) => setError(e.message));
    getMe().then((me) => setMeId(me.id), () => undefined);
  }, [loggedIn]);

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

  async function handleCreateTrip(input: CreateTripInput) {
    const trip = await createTrip(input);
    setTrips((current) => [trip, ...(current ?? [])]);
    switchTrip(trip.id);
  }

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

  return {
    trips,
    setTrips,
    tripsRef,
    error,
    meId,
    setTripAreas,
    handleCreateTrip,
    handleSaveSettings,
    handleExportTrip,
    handleImportBackup,
    handleDeleteTrip,
  };
}
