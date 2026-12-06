import { z } from "zod";
import { legSchema, travelModeSchema } from "../legs";
import { startDateSchema } from "../trip-dates";
import { nightsField, title } from "./common";
import { eventSchema } from "./event";
import { noteSchema } from "./note";
import { todoSchema } from "./todo";

export const daySchema = z.object({
  id: z.uuid(),
  position: z.number().int().positive(),
  events: z.array(eventSchema),
});

export const tripSchema = z.object({
  id: z.uuid(),
  title,
  days: z.array(daySchema),
  backlog: z.array(eventSchema),
  archive: z.array(eventSchema),
  // Trip Todos and Event Todos together.
  todos: z.array(todoSchema),
  notes: z.array(noteSchema),
  // Legs between adjacent Events of the Days, and the mode a new Leg starts with.
  legs: z.array(legSchema),
  travelMode: travelModeSchema,
  // The first Day's calendar date, or null: Days are then just Day 1, Day 2... (PRD §3.1).
  startDate: startDateSchema.nullable(),
  // What the user may do with it: the Owner also shares and deletes; an Editor edits (PRD §8).
  // "viewer": the Trip opened through its share link (read-only; no Todos, Notes or Archive).
  role: z.enum(["owner", "editor", "viewer"]),
});

// The most Days a Trip may hold: when it is made, when Days are added and when a backup is imported.
export const MAX_TRIP_DAYS = 100;
// How many Days the forms for a Blank Trip start with.
export const DEFAULT_TRIP_DAYS = 3;
export const createTripInputSchema = z.object({
  title,
  travelMode: travelModeSchema.optional(),
  startDate: startDateSchema.nullable().optional(),
  // How many empty Days the new Trip has; 1 when not given.
  days: z.number().int().min(1).max(MAX_TRIP_DAYS).optional(),
});
// Trip settings: the start date (null clears it), the title and the default travel mode. At least one is given.
export const updateTripInputSchema = z
  .object({ startDate: startDateSchema.nullable().optional(), title: title.optional(), travelMode: travelModeSchema.optional() })
  .refine((input) => input.startDate !== undefined || input.title !== undefined || input.travelMode !== undefined, { message: "Nothing to change" });
export type UpdateTripInput = z.infer<typeof updateTripInputSchema>;
// The answer to opening the sample Trip (PRD §1): the user's copy, and whether this request made it.
export const sampleTripResponseSchema = z.object({ tripId: z.uuid(), created: z.boolean() });
export type SampleTripResponse = z.infer<typeof sampleTripResponseSchema>;

export type Day = z.infer<typeof daySchema>;
export type Trip = z.infer<typeof tripSchema>;
export type CreateTripInput = z.infer<typeof createTripInputSchema>;

export const createDayInputSchema = z.object({ position: z.number().int().positive() });
export const reorderDaysInputSchema = z.object({ dayIds: z.array(z.uuid()) });

// Putting a deleted Day back (undo): the Day with its old position, and the Events that were moved
// or adjusted when it was deleted, as they were.
export const restoreDayInputSchema = z.object({
  dayId: z.uuid(),
  position: z.number().int().positive(),
  placements: z.array(z.object({ eventId: z.uuid(), dayId: z.uuid(), nights: nightsField })),
});
export type RestoreDayInput = z.infer<typeof restoreDayInputSchema>;

// What deleting a Day returns: the Trip's Days and Backlog after the change.
export const dayDeletionSchema = z.object({ days: z.array(daySchema), backlog: z.array(eventSchema) });
export type DayDeletion = z.infer<typeof dayDeletionSchema>;

export type CreateDayInput = z.infer<typeof createDayInputSchema>;
export type ReorderDaysInput = z.infer<typeof reorderDaysInputSchema>;
