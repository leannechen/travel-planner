import { z } from "zod";

// A place is stored on an Event by its provider id only (Google allows storing place ids, not the
// rest of its place data; ADR 0007). The name, address and coordinates are looked up by id.
export const placeIdSchema = z.string().trim().min(1).max(300);
export const INTERFACE_LANGUAGES = ["en", "zh"] as const;

// The language place names and addresses are asked in.
export const placeLanguageSchema = z.enum(INTERFACE_LANGUAGES);
export type PlaceLanguage = z.infer<typeof placeLanguageSchema>;

export const placeSchema = z.object({
  id: placeIdSchema,
  name: z.string(),
  address: z.string(),
  // A short form of the address for the Event block, like "Fushimi Ward, Kyoto"; empty when the
  // provider has none. Never stored on an Event (PRD §3.2).
  area: z.string(),
  // Set only when the text is not in the asked language, because that could not be fetched.
  language: placeLanguageSchema.optional(),
  lat: z.number(),
  lng: z.number(),
  // Local time at the place, minutes ahead of UTC; used to turn a Day's clock time into a departure time.
  utcOffsetMinutes: z.number().int().optional(),
});
export type Place = z.infer<typeof placeSchema>;
export const MAX_PLACE_QUERY_LENGTH = 200;
export const MAX_PLACE_IDS = 20;

// A place's Google photo as the server hands it out (step 41): a short-lived address to show the
// picture from, the authors to credit, and the place's page on Google Maps. Never stored.
const photoAuthorSchema = z.object({ name: z.string(), uri: z.string().nullable() });
export const placePhotoSchema = z.object({
  photoUri: z.string(),
  authors: z.array(photoAuthorSchema),
  mapsUri: z.string().nullable(),
});
// What the server keeps of a place's photo: the provider's reference and the authors, never the picture.
export const placePhotoRefSchema = z.object({ name: z.string(), authors: z.array(photoAuthorSchema) });
export type PlacePhotoRef = z.infer<typeof placePhotoRefSchema>;
export type PlacePhoto = z.infer<typeof placePhotoSchema>;
