import type { Event } from "@travel-planner/shared";
import { asc } from "drizzle-orm";
import { events } from "../db/schema";

// How an Event row is read and handed out, shared by everything that returns Events.

export function toEvent(row: Pick<typeof events.$inferSelect, keyof Event>): Event {
  return {
    id: row.id,
    dayId: row.dayId,
    holding: row.holding,
    kind: row.kind,
    title: row.title,
    startMinute: row.startMinute,
    durationMinutes: row.durationMinutes,
    transportLabel: row.transportLabel,
    nights: row.nights,
    checkInMinute: row.checkInMinute,
    checkOutMinute: row.checkOutMinute,
    description: row.description,
    phone: row.phone,
    email: row.email,
    website: row.website,
    bookingUrl: row.bookingUrl,
    placeId: row.placeId,
    destinationId: row.destinationId,
    openingHoursOn: row.openingHoursOn,
    imageId: row.imageId,
    placePhotoHidden: row.placePhotoHidden,
  };
}

export const eventColumns = {
  id: true,
  dayId: true,
  holding: true,
  kind: true,
  title: true,
  startMinute: true,
  durationMinutes: true,
  transportLabel: true,
  nights: true,
  checkInMinute: true,
  checkOutMinute: true,
  description: true,
  phone: true,
  email: true,
  website: true,
  bookingUrl: true,
  placeId: true,
  destinationId: true,
  openingHoursOn: true,
  imageId: true,
  placePhotoHidden: true,
} as const;

export const arrivalOrder = [asc(events.createdAt), asc(events.id)];

// The same columns, for a select (the query API above takes `eventColumns`).
export const eventColumnsSelect = {
  id: events.id,
  dayId: events.dayId,
  holding: events.holding,
  kind: events.kind,
  title: events.title,
  startMinute: events.startMinute,
  durationMinutes: events.durationMinutes,
  transportLabel: events.transportLabel,
  nights: events.nights,
  checkInMinute: events.checkInMinute,
  checkOutMinute: events.checkOutMinute,
  description: events.description,
  phone: events.phone,
  email: events.email,
  website: events.website,
  bookingUrl: events.bookingUrl,
  placeId: events.placeId,
  destinationId: events.destinationId,
  openingHoursOn: events.openingHoursOn,
  imageId: events.imageId,
  placePhotoHidden: events.placePhotoHidden,
};
