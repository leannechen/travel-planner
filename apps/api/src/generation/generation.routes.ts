import { generateTripInputSchema, type SampleTripResponse } from "@travel-planner/shared";
import express from "express";
import { z } from "zod";
import type { AppContext } from "../app-context";
import { placeLanguage } from "../http";
import { hasUserRoom, LimitReached } from "../quota/limits";
import { generationsSummary, getGeneration, startGeneration, type GenerationDeps } from "./generations";
import { openSampleTrip } from "./sample-trip";

// The sample Trip and Trips made with AI.
export function generationRoutes(ctx: AppContext, { generationDeps }: { generationDeps: GenerationDeps }): express.Router {
  const { db, places, locals, depsFor } = ctx;
  const router = express.Router();

  // The user's copy of the sample Trip, made on the first request and opened after that (PRD §1).
  // Guests too: this is how a new visitor gets a first Trip.
  router.post("/sample-trip", async (req, res) => {
    const lang = placeLanguage.parse(req.query.lang);
    const opened: SampleTripResponse = await openSampleTrip(db, depsFor(req, res), res.locals.userId, undefined, places, lang);
    res.status(opened.created ? 201 : 200).json(opened);
  });

  // AI generation (PRD §7) is for accounts only; a guest is asked to log in.
  const generationParamsSchema = z.object({ generationId: z.uuid() });
  // Generations still running in this process, so tests can wait for them.
  const pendingGenerations = new Set<Promise<void>>();
  locals.pendingGenerations = pendingGenerations;
  router.use("/generations", (_req, res, next) => {
    if (res.locals.accountId) next();
    else res.status(403).json({ error: "Log in to create a Trip with AI", code: "login_required" });
  });
  router.get("/generations", async (_req, res) => {
    res.json(await generationsSummary(db, res.locals.userId));
  });
  router.post("/generations", async (req, res) => {
    const input = generateTripInputSchema.parse(req.body);
    // Before the model is paid for and the daily attempt used.
    if (!(await hasUserRoom(db, res.locals.userId))) throw new LimitReached("trips");
    const started = await startGeneration(db, generationDeps, res.locals.userId, input);
    if (started === "limit") res.status(429).json({ error: "Daily limit reached. You can create another Trip with AI tomorrow.", code: "daily_limit" });
    else if (started === "running") res.status(409).json({ error: "A Trip is already being created", code: "generation_running" });
    else {
      pendingGenerations.add(started.done);
      void started.done.finally(() => pendingGenerations.delete(started.done));
      res.status(202).json(started.generation);
    }
  });
  router.get("/generations/:generationId", async (req, res) => {
    const { generationId } = generationParamsSchema.parse(req.params);
    const generation = await getGeneration(db, res.locals.userId, generationId);
    if (!generation) {
      res.status(404).json({ error: "Generation not found", code: "generation_not_found" });
      return;
    }
    res.json(generation);
  });

  return router;
}
