import { MAX_PLACE_IDS, placeIdSchema, placeLanguageSchema } from "@travel-planner/shared";
import { z } from "zod";

// Request parts that the routes of several features read alike.

export const tripParamsSchema = z.object({ tripId: z.uuid() });
export const dayParamsSchema = z.object({ tripId: z.uuid(), dayId: z.uuid() });

export const placeLanguage = placeLanguageSchema.default("en");
export const idsQuerySchema = z.object({
  lang: placeLanguage,
  ids: z
    .string()
    .transform((value) => value.split(",").filter(Boolean))
    .pipe(z.array(placeIdSchema).max(MAX_PLACE_IDS)),
});
