import { and, eq, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { trips } from "../db/schema";

// A transaction, as the functions that run inside one take it.
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// A Trip the user owns or has been invited to edit. Everything but sharing needs this much (PRD §8).
export const editableBy = (userId: string) =>
  or(
    eq(trips.ownerId, userId),
    sql`exists (select 1 from trip_members tm where tm."tripId" = ${trips.id} and tm."userId" = ${userId})`,
  )!;

// Takes a shared lock on the Trip row, when the user can edit the Trip (false when not).
export async function lockTripToEdit(tx: Tx, userId: string, tripId: string) {
  const [trip] = await tx
    .select({ id: trips.id })
    .from(trips)
    .where(and(eq(trips.id, tripId), editableBy(userId)))
    .for("share");
  return !!trip;
}

export async function canEditTrip(db: Db, userId: string, tripId: string) {
  const [trip] = await db
    .select({ id: trips.id })
    .from(trips)
    .where(and(eq(trips.id, tripId), editableBy(userId)));
  return !!trip;
}
