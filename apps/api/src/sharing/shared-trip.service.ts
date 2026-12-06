import type { Trip } from "@travel-planner/shared";
import { and, asc, eq, inArray, isNotNull, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { days, eventImages, events, legs, trips } from "../db/schema";
import type { StoredImage } from "../events/event-images.service";
import { arrivalOrder, eventColumns } from "../events/event-rows";

// The Trip as someone with its share link sees it: Days, Backlog and Legs, without Todos, Notes or
// the Archive (PRD §8). "off" when the Owner turned the link off; undefined when no Trip has it.
export async function getSharedTrip(db: Db, token: string): Promise<Trip | "off" | undefined> {
  const row = await db.query.trips.findFirst({
    where: eq(trips.shareToken, token),
    columns: { id: true, title: true, travelMode: true, startDate: true, shareEnabled: true },
    with: {
      days: {
        orderBy: asc(days.position),
        columns: { id: true, position: true },
        with: { events: { orderBy: [asc(events.startMinute), ...arrivalOrder], columns: eventColumns } },
      },
      events: { where: eq(events.holding, "backlog"), orderBy: arrivalOrder, columns: eventColumns },
      legs: {
        orderBy: asc(legs.id),
        columns: { id: true, dayId: true, fromEventId: true, toEventId: true, mode: true, durationMinutes: true, distanceMeters: true, manual: true },
      },
    },
  });
  if (!row) return undefined;
  if (!row.shareEnabled) return "off";
  return {
    id: row.id,
    title: row.title,
    travelMode: row.travelMode,
    startDate: row.startDate,
    role: "viewer",
    days: row.days,
    legs: row.legs,
    backlog: row.events,
    archive: [],
    todos: [],
    notes: [],
  };
}

// The Trip behind a share link that is on (for the Viewer's live connection and place lookups).
export async function sharedTripId(db: Db, token: string): Promise<string | undefined> {
  const [row] = await db.select({ id: trips.id }).from(trips).where(and(eq(trips.shareToken, token), eq(trips.shareEnabled, true)));
  return row?.id;
}

// Which of these places the shared Trip's visible Events (and the destinations of its Transport events) use,
// so the link is not a way to read the paid provider through our cache.
export async function sharedPlaceIds(db: Db, token: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ placeId: events.placeId, destinationId: events.destinationId })
    .from(events)
    .innerJoin(trips, eq(events.tripId, trips.id))
    .where(
      and(
        eq(trips.shareToken, token),
        eq(trips.shareEnabled, true),
        // What a Viewer sees: Events on a Day or in the Backlog, never the Archive.
        or(isNotNull(events.dayId), eq(events.holding, "backlog")),
        or(inArray(events.placeId, ids), inArray(events.destinationId, ids)),
      ),
    );
  const used = new Set(rows.flatMap((r) => [r.placeId, r.destinationId]));
  return ids.filter((id) => used.has(id));
}

// The same for a Viewer: only Events that Viewer sees (on a Day or in the Backlog, never the
// Archive) of a Trip whose link is on.
export async function findSharedEventImage(db: Db, token: string, eventId: string): Promise<StoredImage | undefined> {
  const [row] = await db
    .select({ key: eventImages.storageKey, contentType: eventImages.contentType, imageId: eventImages.id })
    .from(eventImages)
    .innerJoin(events, eq(events.id, eventImages.eventId))
    .innerJoin(trips, eq(trips.id, events.tripId))
    .where(
      and(
        eq(events.id, eventId),
        eq(trips.shareToken, token),
        eq(trips.shareEnabled, true),
        or(isNotNull(events.dayId), eq(events.holding, "backlog")),
      ),
    );
  return row;
}

// The place of an Event a Viewer sees (on a Day or in the Backlog, never the Archive) of a Trip whose
// link is on, for its place photo (step 41).
export async function findSharedEventPlace(db: Db, token: string, eventId: string) {
  const [row] = await db
    .select({ placeId: events.placeId, imageId: events.imageId, placePhotoHidden: events.placePhotoHidden })
    .from(events)
    .innerJoin(trips, eq(trips.id, events.tripId))
    .where(and(eq(events.id, eventId), eq(trips.shareToken, token), eq(trips.shareEnabled, true), or(isNotNull(events.dayId), eq(events.holding, "backlog"))));
  return row;
}
