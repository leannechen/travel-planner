import type { CreateNoteInput, Note, RestoreNoteInput, UpdateNoteInput } from "@travel-planner/shared";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { notes } from "../db/schema";
import { takeTripRoom } from "../quota/limits";
import { canEditTrip, lockTripToEdit } from "../trips/access";

function toNote(row: typeof notes.$inferSelect): Note {
  return { id: row.id, body: row.body, pinned: row.pinned, updatedAt: row.updatedAt.toISOString() };
}

// Notes: each function returns undefined when the Trip is not owned by this user (or the Note is
// not in it).

export async function addNote(db: Db, userId: string, tripId: string, input: CreateNoteInput): Promise<Note | undefined> {
  return db.transaction(async (tx) => {
    // The Trip row first (shared), as the other writers do: the size lock always comes after it.
    if (!(await lockTripToEdit(tx, userId, tripId))) return undefined;
    await takeTripRoom(tx, tripId, "notes");
    const [row] = await tx.insert(notes).values({ tripId, body: input.body }).returning();
    return toNote(row!);
  });
}

// Editing the text moves the Note to the top of the list; pinning does not.
export async function updateNote(
  db: Db,
  userId: string,
  tripId: string,
  noteId: string,
  input: UpdateNoteInput,
): Promise<Note | undefined> {
  if (!(await canEditTrip(db, userId, tripId))) return undefined;
  const [row] = await db
    .update(notes)
    .set({ ...input, ...(input.body !== undefined ? { updatedAt: sql`now()` } : {}) })
    .where(and(eq(notes.id, noteId), eq(notes.tripId, tripId)))
    .returning();
  return row && toNote(row);
}

export async function deleteNote(db: Db, userId: string, tripId: string, noteId: string): Promise<true | undefined> {
  if (!(await canEditTrip(db, userId, tripId))) return undefined;
  const rows = await db
    .delete(notes)
    .where(and(eq(notes.id, noteId), eq(notes.tripId, tripId)))
    .returning({ id: notes.id });
  return rows.length > 0 ? true : undefined;
}

// Undoes deleteNote: the Note comes back with its old id, pin and edit time. Returns "exists" when
// a Note with that id is there already.
export async function restoreNote(
  db: Db,
  userId: string,
  tripId: string,
  input: RestoreNoteInput,
): Promise<Note | undefined | "exists"> {
  const { note } = input;
  return db.transaction(async (tx) => {
    if (!(await lockTripToEdit(tx, userId, tripId))) return undefined;
    await takeTripRoom(tx, tripId, "notes");
    const [row] = await tx
      .insert(notes)
      .values({ id: note.id, tripId, body: note.body, pinned: note.pinned, updatedAt: new Date(note.updatedAt) })
      .onConflictDoNothing()
      .returning();
    return row ? toNote(row) : "exists";
  });
}
