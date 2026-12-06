import { createTripInputSchema, updateTripInputSchema } from "@travel-planner/shared";
import express from "express";
import type { AppContext } from "../app-context";
import { tripParamsSchema } from "../http";
import { createTrip, deleteTrip, listTrips, updateTrip } from "./trips.service";

export function tripsRoutes(ctx: AppContext): express.Router {
  const { db, images, live } = ctx;
  const router = express.Router();

  router.get("/trips", async (_req, res) => {
    res.json(await listTrips(db, res.locals.userId));
  });

  router.post("/trips", async (req, res) => {
    const input = createTripInputSchema.parse(req.body);
    res.status(201).json(await createTrip(db, res.locals.userId, input));
  });

  router.patch("/trips/:tripId", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    const input = updateTripInputSchema.parse(req.body);
    const trip = await updateTrip(db, res.locals.userId, tripId, input);
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    res.json(trip);
  });

  // Owner only; an Editor's Trip answers 404 as if it were not theirs. Everything in the Trip goes,
  // the uploaded image files too, and anyone with it open is disconnected.
  router.delete("/trips/:tripId", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    const gone = { imageKeys: [] as string[] };
    if (!(await deleteTrip(db, res.locals.userId, tripId, gone))) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    live.kickAll(tripId);
    await Promise.allSettled(gone.imageKeys.map((key) => images.delete(key)));
    res.status(204).end();
  });

  return router;
}
