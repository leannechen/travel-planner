import { z } from "zod";
import { kindSchema, transportLabelSchema } from "./event";
import { travelModeSchema } from "../legs";
import { INTERFACE_LANGUAGES } from "./place";

// AI generation (PRD §7, ADR 0008): what one generation may make. How many a user may start is in
// limits.ts.
export const MAX_AI_DAYS = 14;
export const MAX_AI_EVENTS_PER_DAY = 6;
// Place searches per generation; Events past it get no place (place lookups cost the most).
export const MAX_AI_PLACE_LOOKUPS = 60;
export const MAX_AI_PROMPT_LENGTH = 1000;
// The interface languages; the Trip is written in the one the user has.
export const AI_LANGUAGES = INTERFACE_LANGUAGES;
export const generateTripInputSchema = z.object({
  prompt: z.string().trim().min(1, "Describe the trip").max(MAX_AI_PROMPT_LENGTH),
  language: z.enum(AI_LANGUAGES),
});
export type GenerateTripInput = z.infer<typeof generateTripInputSchema>;

// What the model answers. It is loose on purpose (`normalizeItinerary` makes it fit the app's rules)
// and every field is present, possibly null, as strict structured output requires.
export const aiEventSchema = z.object({
  title: z.string(),
  kind: kindSchema,
  // "HH:MM", 24-hour clock.
  start: z.string(),
  durationMinutes: z.number(),
  // A specific named place to look up ("Uffizi Gallery, Florence"), or null for a general one ("Lunch").
  // For Transport, where it leaves from; `destinationQuery` is where it arrives.
  placeQuery: z.string().nullable(),
  destinationQuery: z.string().nullable(),
  transportLabel: transportLabelSchema.nullable(),
  // Lodging only: the nights from this Day on.
  nights: z.number().nullable(),
  description: z.string().nullable(),
});
export const aiItinerarySchema = z.object({
  title: z.string(),
  // "YYYY-MM-DD" when the prompt gives dates, else null.
  startDate: z.string().nullable(),
  // How the prompt says the traveller gets around ("by car", "on foot"), else null.
  travelMode: travelModeSchema.nullable(),
  days: z.array(z.object({ events: z.array(aiEventSchema) })),
});
export type AiEvent = z.infer<typeof aiEventSchema>;
export type AiItinerary = z.infer<typeof aiItinerarySchema>;

// A generation as the web app follows it. A failed one says why: "unusable" when the model could not
// make a Trip of the prompt (or refused), "failed" when something went wrong and trying again may work.
export const generationSchema = z.object({
  id: z.uuid(),
  status: z.enum(["running", "done", "failed"]),
  tripId: z.uuid().nullable(),
  failure: z.enum(["unusable", "failed"]).nullable(),
});
export type Generation = z.infer<typeof generationSchema>;
// How many generations the user has left today, and the one still running, if any.
export const generationsSummarySchema = z.object({ remaining: z.number().int().min(0), running: generationSchema.nullable() });
export type GenerationsSummary = z.infer<typeof generationsSummarySchema>;
