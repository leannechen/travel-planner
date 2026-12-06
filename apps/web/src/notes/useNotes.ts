import { noteTitle, type Note, type Trip } from "@travel-planner/shared";
import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { addNote, deleteNote, restoreNote, updateNote } from "../api/api";
import { useT } from "../i18n/preferences";
import type { Toasted } from "../trips/TripCard";

type Deps = {
  setTrips: Dispatch<SetStateAction<Trip[] | undefined>>;
  // Runs a change, showing its failure as the page's save error and passing it on.
  failing: <T>(action: () => Promise<T>) => Promise<T>;
  setToast: (toast: Toasted | undefined) => void;
  setSaveError: (error: string | undefined) => void;
};

// The Notes panel (one Trip's at a time) and the changes made in it.
export function useNotes({ setTrips, failing, setToast, setSaveError }: Deps) {
  const t = useT();
  // The Trip whose Notes panel is open. The shortcut opens it for the Trip being worked on.
  const [notesTripId, setNotesTripId] = useState<string | undefined>();
  // The open panel's own close, which saves what is typed first.
  const closeNotes = useRef<(() => Promise<boolean>) | undefined>(undefined);
  // The same id, readable from a switch that finishes later.
  const notesTripIdRef = useRef(notesTripId);
  notesTripIdRef.current = notesTripId;

  function setTripNotes(tripId: string, change: (notes: Note[]) => Note[]) {
    setTrips((current) => current?.map((trip) => (trip.id === tripId ? { ...trip, notes: change(trip.notes) } : trip)));
  }

  const handleAddNote = (tripId: string, body: string) =>
    failing(async () => {
      const note = await addNote(tripId, body);
      setTripNotes(tripId, (notes) => [note, ...notes]);
      return note;
    });

  const handleUpdateNote = (tripId: string, noteId: string, input: { body?: string; pinned?: boolean }) =>
    failing(async () => {
      const note = await updateNote(tripId, noteId, input);
      setTripNotes(tripId, (notes) => notes.map((n) => (n.id === note.id ? note : n)));
    });

  // Deleting a Note needs no confirmation; the toast offers Undo for a few seconds.
  const handleDeleteNote = (tripId: string, note: Note) =>
    failing(async () => {
      await deleteNote(tripId, note.id);
      setTripNotes(tripId, (notes) => notes.filter((n) => n.id !== note.id));
      setToast({ id: Date.now(), message: t("notes.deleted", { title: noteTitle(note.body, t("notes.emptyTitle")) }), undo: () => undoDeleteNote(tripId, note) });
    });

  async function undoDeleteNote(tripId: string, note: Note) {
    setToast(undefined);
    setSaveError(undefined);
    try {
      const restored = await restoreNote(tripId, note);
      setTripNotes(tripId, (notes) => [restored, ...notes.filter((n) => n.id !== restored.id)]);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t("day.undoFailed"));
    }
  }

  function toggleNotes(tripId: string) {
    if (notesTripId === tripId) return void closeNotes.current?.();
    setNotesTripId(tripId);
  }

  // Closes the open Notes panel, which saves what is typed first. False when that save failed and
  // the panel stays open; true when it closed or none was open.
  async function closeOpenNotes() {
    return !(notesTripIdRef.current && closeNotes.current && !(await closeNotes.current()));
  }

  return { notesTripId, setNotesTripId, closeNotes, closeOpenNotes, toggleNotes, handleAddNote, handleUpdateNote, handleDeleteNote };
}
