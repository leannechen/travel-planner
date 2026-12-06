import type { Event } from "@travel-planner/shared";
import { and, count, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client";
import { eventImages, events, trips, users } from "../db/schema";
import { editableBy } from "../trips/access";
import { eventColumnsSelect, toEvent } from "./event-rows";
import { findEventPlace } from "./events.service";
import type { ImageStore, PreparedImage } from "./images";

// Gives the Event this image, replacing the one it had (step 39). The file is stored first and the
// row switched in one transaction, so a failure leaves the old image in place; the old file is deleted
// last. Returns the Event, undefined when it is not in this user's Trip, or "limit" when the Trip's
// Owner already keeps as many pictures as `maxImages` allows (for an account or for a guest) and this
// Event has none to replace (step 45). The pictures counted are those in the Owner's Trips, whoever
// uploaded them, so an Editor's uploads use the Owner's share and leave with the Trip.
export async function setEventImage(
  db: Db,
  store: ImageStore,
  userId: string,
  tripId: string,
  eventId: string,
  image: PreparedImage,
  maxImages: { account: number; guest: number } = { account: Infinity, guest: Infinity },
): Promise<Event | "limit" | undefined> {
  if (!(await findEventPlace(db, userId, tripId, eventId))) return undefined;
  const imageId = randomUUID();
  await store.put(imageId, image.bytes);
  let old: string | undefined;
  let event: Event | "limit" | undefined;
  try {
    event = await db.transaction(async (tx) => {
      // The shared lock on the Trip keeps deleteTrip from reading the image keys while this row is
      // not yet committed (it would miss the file). Editing is checked again here: the Editor may
      // have been removed while the file was being stored.
      const [trip] = await tx.select({ id: trips.id, ownerId: trips.ownerId }).from(trips).where(eq(trips.id, tripId)).for("share");
      if (!trip) return undefined;
      // A separate statement: it must see the Editors as they are after the lock was granted, which
      // one that waited for the lock on the same statement would not (removeEditor locks the row too).
      const [allowed] = await tx.select({ id: trips.id }).from(trips).where(and(eq(trips.id, tripId), editableBy(userId)));
      if (!allowed) return undefined;
      const [locked] = await tx
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.id, eventId), eq(events.tripId, tripId)))
        .for("update");
      if (!locked) return undefined;
      // One upload at a time per Owner while the count is checked, so uploads at the same moment
      // cannot go past the limit together.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"images:" + trip.ownerId}))`);
      const [replaced] = await tx.select({ id: eventImages.id }).from(eventImages).where(eq(eventImages.eventId, eventId));
      if (!replaced) {
        const [owner] = await tx.select({ auth0Sub: users.auth0Sub }).from(users).where(eq(users.id, trip.ownerId));
        const [kept] = await tx
          .select({ n: count() })
          .from(eventImages)
          .innerJoin(events, eq(events.id, eventImages.eventId))
          .innerJoin(trips, eq(trips.id, events.tripId))
          .where(eq(trips.ownerId, trip.ownerId));
        if ((kept?.n ?? 0) >= (owner?.auth0Sub ? maxImages.account : maxImages.guest)) return "limit" as const;
      }
      const [previous] = await tx.delete(eventImages).where(eq(eventImages.eventId, eventId)).returning({ key: eventImages.storageKey });
      old = previous?.key;
      await tx.insert(eventImages).values({ id: imageId, eventId, storageKey: imageId, contentType: image.contentType, byteSize: image.bytes.length, createdBy: userId });
      const [row] = await tx.update(events).set({ imageId }).where(eq(events.id, eventId)).returning();
      return toEvent(row!);
    });
  } catch (err) {
    await store.delete(imageId);
    throw err;
  }
  if (!event || event === "limit") {
    // Deleted, or the user lost access, while the file was being stored; or over the user's limit.
    await store.delete(imageId);
    return event;
  }
  if (old) await store.delete(old);
  return event;
}

// Takes the image off the Event. Returns the Event, or undefined when it is not in this user's Trip;
// an Event without an image is returned as it is.
export async function removeEventImage(db: Db, store: ImageStore, userId: string, tripId: string, eventId: string): Promise<Event | undefined> {
  if (!(await findEventPlace(db, userId, tripId, eventId))) return undefined;
  const removed = await db.delete(eventImages).where(eq(eventImages.eventId, eventId)).returning({ key: eventImages.storageKey });
  const [row] = await db.select(eventColumnsSelect).from(events).where(and(eq(events.id, eventId), eq(events.tripId, tripId)));
  for (const { key } of removed) await store.delete(key);
  return row && toEvent(row);
}

export type StoredImage = { key: string; contentType: string; imageId: string };

// The Event's image for someone who can edit the Trip, or undefined.
export async function findEventImage(db: Db, userId: string, tripId: string, eventId: string): Promise<StoredImage | undefined> {
  const [row] = await db
    .select({ key: eventImages.storageKey, contentType: eventImages.contentType, imageId: eventImages.id })
    .from(eventImages)
    .innerJoin(events, eq(events.id, eventImages.eventId))
    .innerJoin(trips, eq(trips.id, events.tripId))
    .where(and(eq(events.id, eventId), eq(events.tripId, tripId), editableBy(userId)));
  return row;
}
