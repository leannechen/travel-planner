import { MAX_PLACE_QUERY_LENGTH } from "@travel-planner/shared";
import express from "express";
import { z } from "zod";
import type { AppContext } from "../app-context";
import { ownPlaceIds } from "../events/events.service";
import { idsQuerySchema, placeLanguage } from "../http";
import { getOpeningHours, getPlaces, searchPlaces } from "./places";

const searchQuerySchema = z.object({ q: z.string().trim().min(1).max(MAX_PLACE_QUERY_LENGTH), lang: placeLanguage });

export function placesRoutes(ctx: AppContext): express.Router {
  const { db, depsFor } = ctx;
  const router = express.Router();

  router.get("/places/search", async (req, res) => {
    const { q, lang } = searchQuerySchema.parse(req.query);
    res.json({ places: await searchPlaces(db, depsFor(req, res).places, q, new Date(), lang) });
  });

  router.get("/places", async (req, res) => {
    const { ids, lang } = idsQuerySchema.parse(req.query);
    res.json({ places: await getPlaces(db, depsFor(req, res).places, ids, new Date(), lang) });
  });

  // The opening hours for these places, for the Events that have them on. A place without hours, or
  // whose hours could not be fetched, is left out, and so is one none of the user's Events uses.
  router.get("/places/opening-hours", async (req, res) => {
    const { ids } = idsQuerySchema.parse(req.query);
    const own = await ownPlaceIds(db, res.locals.userId, ids);
    res.json({ openingHours: Object.fromEntries(await getOpeningHours(db, depsFor(req, res).places, own)) });
  });

  return router;
}
