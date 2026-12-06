import {
  insertAt,
  isReorderOf,
  lodgingAfterDelete,
  lodgingAfterInsert,
  lodgingFits,
  planDayDeletion,
  removeId,
  type Day,
  type DayDeletion,
  type Event,
  type RestoreDayInput,
  type Stay,
} from "@travel-planner/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { days, events, trips } from "../db/schema";
import { arrivalOrder, eventColumns, eventColumnsSelect, toEvent } from "../events/event-rows";
import { takeTripRoom } from "../quota/limits";
import { editableBy, type Tx } from "./access";

// Whether a stay starting on this Day has at least one night and every night on a Day of the Trip.
export async function stayFits(tx: Tx, tripId: string, checkInDayId: string, nights: number | null | undefined) {
  if (!nights) return false;
  const rows = await tx.select({ id: days.id, position: days.position }).from(days).where(eq(days.tripId, tripId));
  const checkIn = rows.find((r) => r.id === checkInDayId);
  return !!checkIn && lodgingFits({ checkInPosition: checkIn.position, nights }, rows.length);
}

type PlacedStay = { id: string; stay: Stay };

// The Trip's Lodgings with the position of their check-in Day, as it is now.
async function loadStays(tx: Tx, tripId: string): Promise<PlacedStay[]> {
  const rows = await tx
    .select({ id: events.id, nights: events.nights, position: days.position })
    .from(events)
    .innerJoin(days, eq(events.dayId, days.id))
    .where(and(eq(days.tripId, tripId), eq(events.kind, "lodging")));
  return rows.flatMap((r) => (r.nights ? [{ id: r.id, stay: { checkInPosition: r.position, nights: r.nights } }] : []));
}

// Writes each stay's nights and points it at the Day that now holds its check-in position.
async function placeStays(tx: Tx, orderedIds: string[], stays: PlacedStay[]) {
  for (const { id, stay } of stays) {
    await tx.update(events).set({ nights: stay.nights, dayId: orderedIds[stay.checkInPosition - 1]! }).where(eq(events.id, id));
  }
}

// Locks the Trip row so concurrent Day changes on one Trip run one after another.
// Returns the Trip's Day ids in position order, or undefined when the user does not own the Trip.
async function lockTripDays(tx: Tx, userId: string, tripId: string): Promise<string[] | undefined> {
  const [trip] = await tx
    .select({ id: trips.id })
    .from(trips)
    .where(and(eq(trips.id, tripId), editableBy(userId)))
    .for("update");
  if (!trip) return undefined;
  const rows = await tx
    .select({ id: days.id })
    .from(days)
    .where(eq(days.tripId, tripId))
    .orderBy(asc(days.position));
  return rows.map((r) => r.id);
}

// Makes positions 1..N follow `orderedIds`. The unique (tripId, position) constraint is checked
// per row, so positions are first moved out of the way (negated) and then written back.
async function applyDayOrder(tx: Tx, tripId: string, orderedIds: string[]) {
  await tx.update(days).set({ position: sql`-${days.position}` }).where(eq(days.tripId, tripId));
  for (const [index, id] of orderedIds.entries()) {
    await tx.update(days).set({ position: index + 1 }).where(eq(days.id, id));
  }
}

async function loadDays(tx: Tx, tripId: string): Promise<Day[]> {
  return tx.query.days.findMany({
    where: eq(days.tripId, tripId),
    orderBy: asc(days.position),
    columns: { id: true, position: true },
    with: {
      events: {
        orderBy: [asc(events.startMinute), asc(events.createdAt), asc(events.id)],
        columns: eventColumns,
      },
    },
  });
}

// Each Day function returns the Trip's Days after the change, or undefined when the user does
// not own the Trip (or, for deletion, the Day is not in it).

// Inserts a new empty Day at `position` (1..N+1); later Days are renumbered.
export async function insertDay(
  db: Db,
  userId: string,
  tripId: string,
  position: number,
): Promise<Day[] | undefined | "invalid-position"> {
  return db.transaction(async (tx) => {
    const ids = await lockTripDays(tx, userId, tripId);
    if (!ids) return undefined;
    if (position > ids.length + 1) return "invalid-position";
    await takeTripRoom(tx, tripId, "days");

    const stays = await loadStays(tx, tripId);
    // Created past the end, then renumbered into place.
    const [day] = await tx
      .insert(days)
      .values({ tripId, position: ids.length + 1 })
      .returning({ id: days.id });
    const order = insertAt(ids, day!.id, position);
    await applyDayOrder(tx, tripId, order);
    await placeStays(tx, order, stays.map(({ id, stay }) => ({ id, stay: lodgingAfterInsert(stay, position, ids.length) })));
    return loadDays(tx, tripId);
  });
}

// `dayIds` must be exactly the Trip's Day ids in the new order.
export async function reorderDays(
  db: Db,
  userId: string,
  tripId: string,
  dayIds: string[],
): Promise<Day[] | undefined | "invalid-order"> {
  return db.transaction(async (tx) => {
    const ids = await lockTripDays(tx, userId, tripId);
    if (!ids) return undefined;
    if (!isReorderOf(ids, dayIds)) return "invalid-order";

    // A stay is tied to positions, so it stays where it is and points at the Day now there.
    const stays = await loadStays(tx, tripId);
    await applyDayOrder(tx, tripId, dayIds);
    await placeStays(tx, dayIds, stays);
    return loadDays(tx, tripId);
  });
}

async function loadBacklog(tx: Tx, tripId: string): Promise<Event[]> {
  const rows = await tx
    .select(eventColumnsSelect)
    .from(events)
    .where(and(eq(events.tripId, tripId), eq(events.holding, "backlog")))
    .orderBy(...arrivalOrder);
  return rows.map(toEvent);
}

// Deletes a Day (a Trip keeps at least one). Its Events go to the Backlog, with their details and
// start time; a Lodging only loses a night, unless that was its only one (PRD §3.1, §3.2). Later
// Days are renumbered. Returns the Trip's Days and Backlog after the change.
export async function deleteDay(
  db: Db,
  userId: string,
  tripId: string,
  dayId: string,
): Promise<DayDeletion | undefined | "last-day"> {
  return db.transaction(async (tx) => {
    const ids = await lockTripDays(tx, userId, tripId);
    if (!ids?.includes(dayId)) return undefined;
    if (ids.length === 1) return "last-day";

    const plan = planDayDeletion(await loadDays(tx, tripId), dayId);
    const movedIds = new Set(plan.moved.map((e) => e.id));
    if (movedIds.size > 0) {
      // Before the Day is deleted, so none of them is cascaded away with it.
      await tx.update(events).set({ dayId: null, holding: "backlog" }).where(inArray(events.id, [...movedIds]));
    }

    const position = ids.indexOf(dayId) + 1;
    const adjusted: PlacedStay[] = [];
    for (const { id, stay } of await loadStays(tx, tripId)) {
      const result = lodgingAfterDelete(stay, position);
      if (result !== "empty") adjusted.push({ id, stay: result });
    }

    const order = removeId(ids, dayId);
    // Also before the deletion, for the same reason.
    await placeStays(tx, order, adjusted);
    await tx.delete(days).where(eq(days.id, dayId));
    await applyDayOrder(tx, tripId, order);
    return { days: await loadDays(tx, tripId), backlog: await loadBacklog(tx, tripId) };
  });
}

// Undoes deleteDay: the Day comes back with its old id at its old position, and each placement
// puts an Event back on the Day (and, for a Lodging, its nights) as it was. Placements are
// trusted to be what the client saw before the deletion, so they only need to name this Trip's
// Events and Days. Returns undefined when the user does not own the Trip.
class RestoreRefused extends Error {}

export async function restoreDay(
  db: Db,
  userId: string,
  tripId: string,
  input: RestoreDayInput,
): Promise<DayDeletion | undefined | "invalid" | "exists"> {
  try {
    return await restoreInTransaction(db, userId, tripId, input);
  } catch (err) {
    if (err instanceof RestoreRefused) return "invalid";
    throw err;
  }
}

async function restoreInTransaction(
  db: Db,
  userId: string,
  tripId: string,
  input: RestoreDayInput,
): Promise<DayDeletion | undefined | "invalid" | "exists"> {
  return db.transaction(async (tx) => {
    const ids = await lockTripDays(tx, userId, tripId);
    if (!ids) return undefined;
    if (input.position > ids.length + 1) return "invalid";
    const [taken] = await tx.select({ id: days.id }).from(days).where(eq(days.id, input.dayId));
    if (taken) return "exists";

    const order = insertAt(ids, input.dayId, input.position);
    const placed = input.placements.map((p) => p.eventId);
    const own = placed.length
      ? await tx
          .select({ id: events.id, holding: events.holding, tripId: events.tripId })
          .from(events)
          .where(inArray(events.id, placed))
      : [];
    const dayKnown = (id: string) => order.includes(id);
    // An Event of another Trip is refused; one deleted since (PRD §5 allows it) is simply skipped.
    if (new Set(placed).size !== placed.length || own.some((e) => e.tripId !== tripId) || !input.placements.every((p) => dayKnown(p.dayId))) {
      return "invalid";
    }

    // An Event archived since the deletion stays archived.
    const archived = new Set(own.filter((e) => e.holding === "archive").map((e) => e.id));
    const present = new Set(own.map((e) => e.id));
    const placements = input.placements.filter((p) => present.has(p.eventId) && !archived.has(p.eventId));

    await takeTripRoom(tx, tripId, "days");
    await tx.insert(days).values({ id: input.dayId, tripId, position: ids.length + 1 });
    await applyDayOrder(tx, tripId, order);
    for (const p of placements) {
      await tx
        .update(events)
        .set({ dayId: p.dayId, holding: null, ...(p.nights === null ? {} : { nights: p.nights }) })
        .where(eq(events.id, p.eventId));
    }
    // Days may have changed since the deletion, so every stay must still fit.
    for (const { id, stay } of await loadStays(tx, tripId)) {
      if (placements.some((p) => p.eventId === id) && !lodgingFits(stay, order.length)) {
        throw new RestoreRefused();
      }
    }
    return { days: await loadDays(tx, tripId), backlog: await loadBacklog(tx, tripId) };
  });
}
