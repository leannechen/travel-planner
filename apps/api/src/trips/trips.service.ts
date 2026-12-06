import type { CreateTripInput, TravelMode, Trip, UpdateTripInput } from "@travel-planner/shared";
import { and, asc, desc, eq, isNotNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { days, eventImages, events, legs, notes, trips } from "../db/schema";
import { arrivalOrder, eventColumns } from "../events/event-rows";
import { takeUserRoom } from "../quota/limits";
import { todoOrder } from "../todos/todos.service";
import { editableBy } from "./access";

// The user's Trips, newest first; with `only`, just that Trip when it is theirs.
export async function listTrips(db: Db, userId: string, only?: string): Promise<Trip[]> {
  const rows = await db.query.trips.findMany({
    // Written against the query's own table alias, so it cannot reuse `editableBy`.
    where: (t) =>
      and(
        or(
          eq(t.ownerId, userId),
          sql`exists (select 1 from trip_members tm where tm."tripId" = ${t.id} and tm."userId" = ${userId})`,
        ),
        only === undefined ? undefined : eq(t.id, only),
      ),
    orderBy: [desc(trips.createdAt), desc(trips.id)],
    columns: { id: true, title: true, travelMode: true, startDate: true, ownerId: true },
    with: {
      days: {
        orderBy: asc(days.position),
        columns: { id: true, position: true },
        with: {
          events: {
            orderBy: [asc(events.startMinute), ...arrivalOrder],
            columns: eventColumns,
          },
        },
      },
      events: {
        where: isNotNull(events.holding),
        orderBy: arrivalOrder,
        columns: eventColumns,
      },
      todos: {
        orderBy: todoOrder,
        columns: { id: true, eventId: true, text: true, done: true, createdBy: true },
      },
      notes: {
        orderBy: [desc(notes.updatedAt), asc(notes.id)],
        columns: { id: true, body: true, pinned: true, updatedAt: true },
      },
      legs: {
        orderBy: asc(legs.id),
        columns: { id: true, dayId: true, fromEventId: true, toEventId: true, mode: true, durationMinutes: true, distanceMeters: true, manual: true },
      },
    },
  });
  return rows.map(({ events: held, notes: noteRows, ownerId, ...trip }) => ({
    ...trip,
    role: ownerId === userId ? ("owner" as const) : ("editor" as const),
    notes: noteRows.map((n) => ({ ...n, updatedAt: n.updatedAt.toISOString() })),
    backlog: held.filter((e) => e.holding === "backlog"),
    archive: held.filter((e) => e.holding === "archive"),
  }));
}

export async function createTrip(db: Db, userId: string, input: CreateTripInput): Promise<Trip> {
  return db.transaction(async (tx) => {
    await takeUserRoom(tx, userId);
    const [trip] = await tx
      .insert(trips)
      .values({ ownerId: userId, title: input.title, travelMode: input.travelMode, startDate: input.startDate })
      .returning();
    const made = await tx
      .insert(days)
      .values(Array.from({ length: input.days ?? 1 }, (_, i) => ({ tripId: trip!.id, position: i + 1 })))
      .returning();
    return {
      id: trip!.id,
      title: trip!.title,
      days: made.sort((a, b) => a.position - b.position).map((day) => ({ id: day.id, position: day.position, events: [] })),
      backlog: [],
      archive: [],
      todos: [],
      notes: [],
      legs: [],
      travelMode: trip!.travelMode,
      startDate: trip!.startDate,
      role: "owner",
    };
  });
}

// Changes the Trip's settings; undefined when the user cannot change them. The start date is for the
// Owner and Editors, the default travel mode likewise, the title for the Owner only (PRD §8.1).
export async function updateTrip(
  db: Db,
  userId: string,
  tripId: string,
  input: UpdateTripInput,
): Promise<{ title: string; startDate: string | null; travelMode: TravelMode } | undefined> {
  const [row] = await db
    .update(trips)
    .set({
      ...(input.startDate !== undefined && { startDate: input.startDate }),
      ...(input.title !== undefined && { title: input.title }),
      ...(input.travelMode !== undefined && { travelMode: input.travelMode }),
    })
    .where(and(eq(trips.id, tripId), input.title !== undefined ? eq(trips.ownerId, userId) : editableBy(userId)))
    .returning({ title: trips.title, startDate: trips.startDate, travelMode: trips.travelMode });
  return row;
}

// Deletes the Trip with everything in it (cascade). Owner only; false when it is not theirs. The keys
// of the uploaded images are put in `gone.imageKeys`: the caller deletes the files.
export async function deleteTrip(db: Db, userId: string, tripId: string, gone: { imageKeys: string[] } = { imageKeys: [] }): Promise<boolean> {
  return db.transaction(async (tx) => {
    // The exclusive lock waits for every change in progress (they hold a shared one) and keeps new
    // ones out, so no image is uploaded between reading the keys and deleting the rows.
    const [trip] = await tx
      .select({ id: trips.id })
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.ownerId, userId)))
      .for("update");
    if (!trip) return false;
    const images = await tx
      .select({ key: eventImages.storageKey })
      .from(eventImages)
      .innerJoin(events, eq(events.id, eventImages.eventId))
      .where(eq(events.tripId, tripId));
    gone.imageKeys = images.map((image) => image.key);
    await tx.delete(trips).where(eq(trips.id, tripId));
    return true;
  });
}
