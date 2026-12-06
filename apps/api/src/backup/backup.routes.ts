import { backupSchema, MAX_BACKUP_BYTES, MAX_CONCURRENT_IMPORTS, MAX_STORED_IMAGES } from "@travel-planner/shared";
import express from "express";
import type { AppContext } from "../app-context";
import { SeedImageError, SeedImageLimitError, seedLookupCost, writeTripSeed } from "../generation/trip-seed";
import { placeLanguage, tripParamsSchema } from "../http";
import { hasUserRoom, LimitReached } from "../quota/limits";
import { giveBackUsage, remainingUsage, takeUsage, UsageLimitError } from "../quota/usage";
import { listTrips } from "../trips/trips.service";
import { exportBackup } from "./backup";

// The import's address: its body is read by its own route, not by the app's JSON parser.
const IMPORT_ROUTE = "/trips/import";
export const IMPORT_PATH = `/api${IMPORT_ROUTE}`;

export function backupRoutes(ctx: AppContext): express.Router {
  const { db, images, locals, callerOf, metered } = ctx;
  const router = express.Router();

  // Import backup (PRD §9): always a new Trip, written through the same writer as the sample Trip.
  // For accounts only, a limited number a day, and a few at a time: all checked before the (large)
  // file is read, which holds it in memory.
  let importsRunning = 0;
  locals.importsRunning = () => importsRunning;
  // A place is given back when the response is over (also when the client goes away) and the
  // handler is not working any more: a client that leaves while the backup is being written does
  // not free the memory the handler still holds.
  type ImportPlace = { closed: boolean; working: boolean; released: boolean; release(): void };
  const importAllowed: express.RequestHandler = async (req, res, next) => {
    if (!res.locals.accountId) {
      res.status(403).json({ error: "Log in to import a backup", code: "login_required" });
      return;
    }
    // Before the usage is counted and the file is read: a user with no room for a Trip gets nothing from it.
    if (!(await hasUserRoom(db, res.locals.userId))) throw new LimitReached("trips");
    // Told at once, not after the file has been sent and read.
    if (Number(req.headers["content-length"]) > MAX_BACKUP_BYTES) {
      res.setHeader("Connection", "close");
      res.status(413).json({ error: "The backup file is too large", code: "backup_too_large" });
      return;
    }
    if (importsRunning >= MAX_CONCURRENT_IMPORTS) {
      res.setHeader("Retry-After", "30");
      res.status(503).json({ error: "Other backups are being imported. Try again in a moment.", code: "import_busy" });
      return;
    }
    // Already gone (while the login was checked): its "close" has been and will not come again.
    if (res.closed) return;
    importsRunning++;
    const place: ImportPlace = {
      closed: false,
      working: false,
      released: false,
      release() {
        if (place.released || !place.closed || place.working) return;
        place.released = true;
        importsRunning--;
      },
    };
    res.locals.importPlace = place;
    res.once("close", () => {
      place.closed = true;
      place.release();
    });
    await takeUsage(db, callerOf(req, res), "import");
    next();
  };
  const importWorking = (handler: express.RequestHandler): express.RequestHandler => async (req, res, next) => {
    const place = res.locals.importPlace as ImportPlace;
    place.working = true;
    try {
      await handler(req, res, next);
    } finally {
      place.working = false;
      place.release();
    }
  };
  router.post(IMPORT_ROUTE, importAllowed, express.json({ limit: MAX_BACKUP_BYTES }), importWorking(async (req, res) => {
    const parsed = backupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "This is not a valid backup file", code: "invalid_backup" });
      return;
    }
    // The whole Trip or nothing: the most lookups writing it can take are counted first, and one that
    // would need more than are left today is refused rather than written with places or Legs missing.
    // Writing draws on what was counted, and what it did not use is given back.
    const caller = callerOf(req, res);
    const lang = placeLanguage.parse(req.query.lang);
    const needed = await seedLookupCost(db, parsed.data.trip, lang);
    try {
      await takeUsage(db, caller, "lookup", needed);
    } catch (err) {
      if (!(err instanceof UsageLimitError)) throw err;
      const remaining = await remainingUsage(db, caller, "lookup");
      res.status(429).json({ error: `This backup needs ${needed} place and travel time lookups, and ${remaining} are left today`, code: "lookup_limit", needed, remaining });
      return;
    }
    let reserved = needed;
    const deps = metered(async (kind) => {
      if (kind === "lookup" && reserved > 0) reserved--;
      else await takeUsage(db, caller, kind);
    });
    try {
      const tripId = (await writeTripSeed(db, deps, res.locals.userId, parsed.data.trip, { images, maxImages: MAX_STORED_IMAGES, language: lang }))!;
      const [trip] = await listTrips(db, res.locals.userId, tripId);
      res.status(201).json(trip);
    } catch (err) {
      if (err instanceof SeedImageLimitError) {
        res.status(429).json({ error: "This backup has more pictures than you can keep. Remove some pictures first.", code: "image_count_limit" });
        return;
      }
      if (!(err instanceof SeedImageError)) throw err;
      res.status(422).json({ error: err.message, code: "invalid_backup" });
    } finally {
      await giveBackUsage(db, caller, "lookup", reserved);
    }
  }));

  // The full backup of a Trip, as a file to save (Owner or Editor; anyone else gets 404).
  router.get("/trips/:tripId/backup", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    const backup = await exportBackup(db, images, res.locals.userId, tripId);
    if (!backup) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    res.json(backup);
  });

  return router;
}
