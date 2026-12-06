import { createLegInputSchema, updateLegInputSchema } from "@travel-planner/shared";
import express from "express";
import { z } from "zod";
import type { AppContext } from "../app-context";
import { tripParamsSchema } from "../http";
import { canEditTrip } from "../trips/access";
import { createLeg, deleteLeg, listLegs, setLegDuration, setLegMode } from "./legs";

const legParamsSchema = z.object({ tripId: z.uuid(), legId: z.uuid() });

export function legsRoutes(ctx: AppContext): express.Router {
  const { db, depsFor } = ctx;
  const router = express.Router();

  router.get("/trips/:tripId/legs", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    if (!(await canEditTrip(db, res.locals.userId, tripId))) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    res.json(await listLegs(db, tripId));
  });

  router.post("/trips/:tripId/legs", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    const input = createLegInputSchema.parse(req.body);
    if (!(await canEditTrip(db, res.locals.userId, tripId))) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    const result = await createLeg(db, depsFor(req, res), tripId, input);
    if (result === "not-adjacent") {
      res.status(400).json({ error: "The two Events are not next to each other in a Day" });
      return;
    }
    if (result === "no-location") {
      res.status(400).json({ error: "Both Events need a location" });
      return;
    }
    if (result === "exists") {
      res.status(409).json({ error: "These Events already have a Leg" });
      return;
    }
    res.status(201).json(result);
  });

  router.patch("/trips/:tripId/legs/:legId", async (req, res) => {
    const { tripId, legId } = legParamsSchema.parse(req.params);
    const input = updateLegInputSchema.parse(req.body);
    if (!(await canEditTrip(db, res.locals.userId, tripId))) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    const result = "mode" in input ? await setLegMode(db, depsFor(req, res), tripId, legId, input.mode) : await setLegDuration(db, tripId, legId, input.durationMinutes);
    if (!result) {
      res.status(404).json({ error: "Leg not found" });
      return;
    }
    if (result === "not-allowed") {
      res.status(409).json({ error: "Only a Leg between two places whose duration cannot be calculated takes a duration by hand", code: "leg_calculated" });
      return;
    }
    res.json(result);
  });

  router.delete("/trips/:tripId/legs/:legId", async (req, res) => {
    const { tripId, legId } = legParamsSchema.parse(req.params);
    if (!(await canEditTrip(db, res.locals.userId, tripId)) || !(await deleteLeg(db, tripId, legId))) {
      res.status(404).json({ error: "Leg not found" });
      return;
    }
    res.status(204).end();
  });

  return router;
}
