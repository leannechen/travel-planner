import type { CreateEventInput, DeletedEvent, Event, HoldingArea, UpdateEventInput } from "@travel-planner/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { days, eventImages, events, todos, tripMembers, trips } from "../db/schema";
import { takeTripRoom } from "../quota/limits";
import { todoOrder, toTodo } from "../todos/todos.service";
import { canEditTrip, editableBy } from "../trips/access";
import { stayFits } from "../trips/days.service";
import { eventColumnsSelect, toEvent } from "./event-rows";

// Returns undefined when the Day is not in a Trip owned by this user.
// Takes a shared lock on the Trip row, so it cannot interleave with a Day change (which holds the
// exclusive lock); otherwise an Event added while its Day is being deleted would be cascaded away.
export async function addEvent(
  db: Db,
  userId: string,
  tripId: string,
  dayId: string,
  input: CreateEventInput,
): Promise<Event | undefined | "invalid-lodging"> {
  return db.transaction(async (tx) => {
    const [trip] = await tx
      .select({ id: trips.id })
      .from(trips)
      .where(and(eq(trips.id, tripId), editableBy(userId)))
      .for("share");
    if (!trip) return undefined;

    // A separate statement: it must see the Days as they are after the lock was granted.
    const [day] = await tx
      .select({ id: days.id })
      .from(days)
      .where(and(eq(days.id, dayId), eq(days.tripId, tripId)));
    if (!day) return undefined;
    if (input.kind === "lodging" && !(await stayFits(tx, tripId, dayId, input.nights))) return "invalid-lodging";

    await takeTripRoom(tx, tripId, "events");
    const [event] = await tx.insert(events).values({ tripId, dayId, ...input }).returning();
    return toEvent(event!);
  });
}

// Adds an Event to the Backlog or the Archive. Returns undefined when the user does not own the
// Trip. A Lodging still needs its nights, but they need not fit the Trip's Days yet.
export async function addHeldEvent(
  db: Db,
  userId: string,
  tripId: string,
  holding: HoldingArea,
  input: CreateEventInput,
): Promise<Event | undefined | "invalid-lodging"> {
  if (input.kind === "lodging" && !input.nights) return "invalid-lodging";
  return db.transaction(async (tx) => {
    const [trip] = await tx
      .select({ id: trips.id })
      .from(trips)
      .where(and(eq(trips.id, tripId), editableBy(userId)))
      .for("share");
    if (!trip) return undefined;
    await takeTripRoom(tx, tripId, "events");
    const [event] = await tx.insert(events).values({ tripId, holding, ...input }).returning();
    return toEvent(event!);
  });
}

// Changes the given fields of an Event; `dayId` moves it onto a Day of the same Trip and `area`
// into the Backlog or the Archive (its start time is kept). Returns undefined when the Event is
// not in a Trip owned by this user, and "invalid-day" when the target Day is not in the Trip.
// Takes the same shared Trip lock as addEvent.
export async function updateEvent(
  db: Db,
  userId: string,
  tripId: string,
  eventId: string,
  input: UpdateEventInput,
): Promise<Event | undefined | "invalid-day" | "invalid-lodging"> {
  return db.transaction(async (tx) => {
    const [trip] = await tx
      .select({ id: trips.id })
      .from(trips)
      .where(and(eq(trips.id, tripId), editableBy(userId)))
      .for("share");
    if (!trip) return undefined;

    const [current] = await tx
      .select({ id: events.id, kind: events.kind, nights: events.nights, dayId: events.dayId, holding: events.holding, placeId: events.placeId })
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.tripId, tripId)))
      // So two updates of one Event run one after another, each checking the latest values.
      .for("update");
    if (!current) return undefined;

    if (input.dayId) {
      const [target] = await tx
        .select({ id: days.id })
        .from(days)
        .where(and(eq(days.id, input.dayId), eq(days.tripId, tripId)));
      if (!target) return "invalid-day";
    }

    // Where the Event ends up: a Day (its id), or a holding area (undefined).
    const finalDayId = input.area ? undefined : (input.dayId ?? current.dayId ?? undefined);
    const kind = input.kind ?? current.kind;
    const nights = input.nights !== undefined ? input.nights : current.nights;
    if (kind === "lodging" && !nights) return "invalid-lodging";
    if (kind === "lodging" && finalDayId && !(await stayFits(tx, tripId, finalDayId, nights))) {
      return "invalid-lodging";
    }

    const { area, ...fields } = input;
    // An Event's Todos are deleted when it is archived, and not brought back (PRD §5).
    if (area === "archive" && current.holding !== "archive") {
      await tx.delete(todos).where(eq(todos.eventId, eventId));
    }
    const place = area ? { dayId: null, holding: area } : input.dayId ? { holding: null } : {};
    // Opening hours belong to the place they were asked for: another place or none turns them off.
    const hours = input.placeId !== undefined && input.placeId !== current.placeId ? { openingHoursOn: false } : {};
    const [event] = await tx
      .update(events)
      .set({ ...fields, ...place, ...hours })
      .where(eq(events.id, eventId))
      .returning();
    return toEvent(event!);
  });
}

// The kind and place of an Event of this user's Trip, for the opening hours request.
export async function findEventPlace(db: Db, userId: string, tripId: string, eventId: string) {
  const [row] = await db
    .select({ kind: events.kind, placeId: events.placeId, imageId: events.imageId, placePhotoHidden: events.placePhotoHidden })
    .from(events)
    .innerJoin(trips, eq(trips.id, events.tripId))
    .where(and(eq(events.id, eventId), eq(events.tripId, tripId), editableBy(userId)));
  return row;
}

// Turns the Event's opening hours on or off (PRD §3.5). On only while its place is still the one
// the hours were fetched for: `placeId` is checked in the same statement, so a place changed in
// between leaves it off. Returns the Event, or undefined when it is not in this user's Trip.
export async function setOpeningHours(
  db: Db,
  userId: string,
  tripId: string,
  eventId: string,
  on: boolean,
  placeId?: string,
): Promise<Event | undefined> {
  const found = await findEventPlace(db, userId, tripId, eventId);
  if (!found) return undefined;
  const [row] = await db
    .update(events)
    .set({ openingHoursOn: on })
    .where(and(eq(events.id, eventId), eq(events.tripId, tripId), placeId ? eq(events.placeId, placeId) : undefined))
    .returning();
  if (row) return toEvent(row);
  const [current] = await db.select().from(events).where(eq(events.id, eventId));
  // Deleted while the hours were being fetched.
  return current && toEvent(current);
}

// Deletes an Event with its Todos and returns both as they were, so the deletion can be undone.
// `gone.imageKey` is set to the key of the Event's image, which went with it: the caller deletes the
// file. It is read under the same lock as an image replacement takes, so the two never interleave.
export async function deleteEvent(
  db: Db,
  userId: string,
  tripId: string,
  eventId: string,
  gone: { imageKey?: string } = {},
): Promise<DeletedEvent | undefined> {
  return db.transaction(async (tx) => {
    const [trip] = await tx
      .select({ id: trips.id })
      .from(trips)
      .where(and(eq(trips.id, tripId), editableBy(userId)))
      .for("share");
    if (!trip) return undefined;
    const [event] = await tx
      .select(eventColumnsSelect)
      .from(events)
      .where(and(eq(events.id, eventId), eq(events.tripId, tripId)))
      .for("update");
    if (!event) return undefined;
    const removedTodos = await tx.select().from(todos).where(eq(todos.eventId, eventId)).orderBy(...todoOrder);
    const [image] = await tx.select({ key: eventImages.storageKey }).from(eventImages).where(eq(eventImages.eventId, eventId));
    gone.imageKey = image?.key;
    // The Todos and the image row are deleted with the Event (cascade).
    await tx.delete(events).where(eq(events.id, eventId));
    return { event: toEvent(event), todos: removedTodos.map(toTodo) };
  });
}

// Undoes deleteEvent: the Event comes back with its old id, and its Todos with it. It returns to
// its Day, or to the Backlog when the Day is gone or a stay's nights no longer fit, so undo never
// fails for that reason. Placed Events are trusted to be what deleteEvent returned.
export async function restoreEvent(
  db: Db,
  userId: string,
  tripId: string,
  input: DeletedEvent,
): Promise<Event | undefined | "invalid" | "exists"> {
  const { event, todos: restored } = input;
  const consistent =
    restored.every((t) => t.eventId === event.id) &&
    new Set(restored.map((t) => t.id)).size === restored.length &&
    // An archived Event has no Todos.
    (event.holding !== "archive" || restored.length === 0);
  if (!consistent) return (await canEditTrip(db, userId, tripId)) ? "invalid" : undefined;

  try {
    return await restoreEventInTransaction(db, userId, tripId, input);
  } catch (err) {
    // Two restores of the same snapshot at once: the second hits the primary key.
    const code = (err as { code?: string; cause?: { code?: string } }).code ?? (err as { cause?: { code?: string } }).cause?.code;
    if (code === "23505") return "exists";
    throw err;
  }
}

async function restoreEventInTransaction(
  db: Db,
  userId: string,
  tripId: string,
  input: DeletedEvent,
): Promise<Event | undefined | "invalid" | "exists"> {
  const { event, todos: restored } = input;
  return db.transaction(async (tx) => {
    // The shared lock keeps the Day from being deleted while the Event is put back on it.
    const [trip] = await tx
      .select({ id: trips.id, ownerId: trips.ownerId })
      .from(trips)
      .where(and(eq(trips.id, tripId), editableBy(userId)))
      .for("share");
    if (!trip) return undefined;

    const [taken] = await tx.select({ id: events.id }).from(events).where(eq(events.id, event.id));
    if (taken) return "exists";
    if (restored.length > 0) {
      const ids = restored.map((t) => t.id);
      const clash = await tx.select({ id: todos.id }).from(todos).where(inArray(todos.id, ids));
      if (clash.length > 0) return "invalid";
    }
    // Both counted before anything is written (the lock is taken again for the second, which is fine).
    await takeTripRoom(tx, tripId, "events");
    if (restored.length > 0) await takeTripRoom(tx, tripId, "todos", restored.length);
    // The snapshot comes from the browser, so an author in it is believed only when they are the
    // Trip's Owner or an Editor; anyone else (an id made up or taken from elsewhere, or an Editor
    // since removed) is replaced by the person restoring.
    const members = await tx.select({ id: tripMembers.userId }).from(tripMembers).where(eq(tripMembers.tripId, tripId));
    const authors = new Set([trip.ownerId, ...members.map((m) => m.id)]);

    let dayId = event.dayId;
    if (dayId) {
      const [day] = await tx
        .select({ id: days.id })
        .from(days)
        .where(and(eq(days.id, dayId), eq(days.tripId, tripId)));
      if (!day || (event.kind === "lodging" && !(await stayFits(tx, tripId, dayId, event.nights)))) dayId = null;
    }
    const place = dayId ? { dayId, holding: null } : { dayId: null, holding: event.holding ?? ("backlog" as const) };
    const [row] = await tx
      .insert(events)
      // The image went with the Event; undo brings back the Event, not the file.
      .values({ ...event, imageId: null, tripId, ...place })
      .returning();
    if (restored.length > 0) {
      // One timestamp apart, so they come back in the order they had.
      const base = Date.now();
      const authorOf = (id: string) => (authors.has(id) ? id : userId);
      await tx.insert(todos).values(restored.map((t, i) => ({ ...t, createdBy: authorOf(t.createdBy), tripId, createdAt: new Date(base + i) })));
    }
    return toEvent(row!);
  });
}

// Which of these places the user's own Events use. Opening hours are only handed out for those, so
// the hours endpoint is not a way to read the paid provider through our cache.
export async function ownPlaceIds(db: Db, userId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .selectDistinct({ placeId: events.placeId })
    .from(events)
    .innerJoin(trips, eq(events.tripId, trips.id))
    .where(and(editableBy(userId), inArray(events.placeId, ids)));
  return rows.map((r) => r.placeId!);
}
