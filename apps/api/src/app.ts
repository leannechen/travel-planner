import { CLIENT_ID_HEADER, MAX_IMAGE_BYTES, type HealthResponse } from "@travel-planner/shared";
import express from "express";
import { z, ZodError } from "zod";
import type { AppContext } from "./app-context";
import { meRoutes } from "./auth/me.routes";
import { authenticate, verifierFromEnv, type TokenVerifier } from "./auth/auth";
import { backupRoutes, IMPORT_PATH } from "./backup/backup.routes";
import type { Db } from "./db/client";
import { eventsRoutes } from "./events/events.routes";
import { imageStoreFromEnv, type ImageStore } from "./events/images";
import { generationRoutes } from "./generation/generation.routes";
import type { ItineraryGenerator } from "./generation/itinerary-generator";
import { itineraryGeneratorFromEnv } from "./generation/openai-generator";
import { isProviderError, syncLegs, type LegDeps } from "./legs/legs";
import { legsRoutes } from "./legs/legs.routes";
import { routeProviderFromEnv, type RouteProvider } from "./legs/route-provider";
import { notesRoutes } from "./notes/notes.routes";
import { getPlaces, PlaceProviderError, placeProviderFromEnv, type PlaceProvider } from "./places/places";
import { placesRoutes } from "./places/places.routes";
import { LimitReached } from "./quota/limits";
import { clientAddress, meteredPlaces, meteredRoutes, takeUsage, UsageLimitError, type Caller } from "./quota/usage";
import { createLiveHub } from "./sharing/live";
import { identityAdminFromEnv, logInvitationMailer, type IdentityAdmin, type InvitationMailer } from "./sharing/sharing";
import { publicSharingRoutes, sharingRoutes } from "./sharing/sharing.routes";
import { todosRoutes } from "./todos/todos.routes";
import { daysRoutes } from "./trips/days.routes";
import { tripsRoutes } from "./trips/trips.routes";
import { serveWeb } from "./web";

// What a refused usage limit tells the person (English; the web app has its own texts).
function usageMessage({ kind, window }: UsageLimitError): string {
  switch (kind) {
    case "import":
      return "You have imported many backups today. Try again tomorrow.";
    case "upload":
      return window === "minute" ? "Too many pictures uploaded. Try again in a minute." : "Today's picture uploads are used up. Try again tomorrow.";
    case "invite":
      return "Too many invitations today. Try again tomorrow.";
    case "resend":
      return "The verification email was sent several times today. Check your inbox and spam folder, or try again tomorrow.";
    case "search":
      return window === "minute" ? "Too many place searches. Try again in a minute." : "Today's place searches are used up. Try again tomorrow.";
    case "lookup":
      return "Today's place and travel time lookups are used up. Try again tomorrow.";
  }
}

const LIMIT_MESSAGES = {
  trips: "You have as many Trips as you can keep. Delete one first.",
  days: "This Trip has as many Days as it can hold.",
  events: "This Trip has as many Events as it can hold.",
  todos: "This Trip has as many Todos as it can hold.",
  notes: "This Trip has as many Notes as it can hold.",
} as const;

export function createApp(db: Db, options: { places?: PlaceProvider; routes?: RouteProvider; generator?: ItineraryGenerator; auth?: TokenVerifier; mailer?: InvitationMailer; identityAdmin?: IdentityAdmin; appOrigin?: string; images?: ImageStore; trustProxy?: string; webDir?: string } = {}) {
  const images = options.images ?? imageStoreFromEnv();
  const mailer = options.mailer ?? logInvitationMailer();
  const identityAdmin = options.identityAdmin ?? identityAdminFromEnv();
  const appOrigin = options.appOrigin ?? process.env.APP_ORIGIN ?? "http://localhost:5173";
  const provider = options.places ?? placeProviderFromEnv();
  const routes = options.routes ?? routeProviderFromEnv();
  // AI generation has its own limits (a few a day, a capped number of places each), so its calls
  // are not counted against the user's.
  const generationDeps = { places: provider, routes, generator: options.generator ?? itineraryGeneratorFromEnv() };
  const callerOf = (req: express.Request, res: express.Response): Caller => ({ userId: res.locals.userId, account: Boolean(res.locals.accountId), ip: clientAddress(req.ip ?? "unknown") });
  const metered = (use: (kind: "search" | "lookup") => Promise<void>): LegDeps => ({ places: meteredPlaces(provider, use), routes: meteredRoutes(routes, use) });
  const depsFor = (req: express.Request, res: express.Response): LegDeps => metered((kind) => takeUsage(db, callerOf(req, res), kind));
  const syncTripLegs = (req: express.Request, res: express.Response, tripId: string) => syncLegs(db, depsFor(req, res), tripId);
  const unknownPlace = async (req: express.Request, res: express.Response, ...ids: (string | null | undefined)[]) => {
    const wanted = ids.filter((id): id is string => Boolean(id));
    return wanted.length > 0 && (await getPlaces(db, depsFor(req, res).places, wanted)).length !== new Set(wanted).size;
  };
  const app = express();
  app.disable("x-powered-by");
  // Behind a proxy (fly.io) the client's address comes from X-Forwarded-For. TRUST_PROXY is Express's
  // "trust proxy" setting: how many proxies to believe, or which addresses; unset, none are.
  const trustProxy = options.trustProxy ?? process.env.TRUST_PROXY;
  if (trustProxy) app.set("trust proxy", /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
  // A backup file can be large (it carries images), so its route reads its own body.
  const jsonBody = express.json();
  app.use((req, res, next) => (req.path === IMPORT_PATH ? next() : jsonBody(req, res, next)));
  const verifier = options.auth ?? verifierFromEnv();
  const live = createLiveHub(db, verifier);
  app.locals.live = live;
  const ctx: AppContext = { db, images, live, places: provider, locals: app.locals, callerOf, metered, depsFor, syncTripLegs, unknownPlace };

  app.get("/api/health", (_req, res) => {
    const body: HealthResponse = { status: "ok" };
    res.json(body);
  });

  app.use("/api", publicSharingRoutes(ctx));

  // Everything below is for an account or a guest session.
  app.use("/api", authenticate(db, verifier));

  // Anyone with the Trip open is told when a request changed it (a Trip is changed by what happens
  // under its address). Sharing is not part of the Trip's content.
  app.use("/api/trips/:tripId", (req, res, next) => {
    const { tripId } = req.params;
    const changes = req.method !== "GET" && !/^\/(invitations|editors|sharing|link)(\/|$)/.test(req.path) && z.uuid().safeParse(tripId).success;
    if (changes) {
      res.on("finish", () => {
        if (res.statusCode < 400) live.publish(String(tripId), req.header(CLIENT_ID_HEADER) ?? null);
      });
    }
    next();
  });

  app.use(
    "/api",
    meRoutes(ctx, { identityAdmin }),
    sharingRoutes(ctx, { mailer, appOrigin }),
    placesRoutes(ctx),
    tripsRoutes(ctx),
    backupRoutes(ctx),
    generationRoutes(ctx, { generationDeps }),
    eventsRoutes(ctx),
    legsRoutes(ctx),
    todosRoutes(ctx),
    notesRoutes(ctx),
    daysRoutes(ctx),
  );

  // Production serves the built web app too (WEB_DIR, set in the Dockerfile); development uses Vite.
  const webDir = options.webDir ?? process.env.WEB_DIR;
  if (webDir) app.use(serveWeb(webDir));

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: "Invalid request", issues: err.issues });
      return;
    }
    // A usage limit (plan step 33); `window` says whether trying again in a minute can help.
    if (err instanceof UsageLimitError) {
      const error = usageMessage(err);
      res.status(429).json({ error, code: `${err.kind}_limit`, window: err.window });
      return;
    }
    if (req.path === IMPORT_PATH) {
      const type = (err as { type?: string }).type;
      if (type === "entity.too.large") {
        res.status(413).json({ error: "The backup file is too large", code: "backup_too_large" });
        return;
      }
      if (type === "entity.parse.failed") {
        res.status(400).json({ error: "This is not a backup file", code: "invalid_backup" });
        return;
      }
    }
    if ((err as { type?: string }).type === "entity.too.large" && req.path.endsWith("/image")) {
      res.status(413).json({ error: `The picture is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB`, code: "image_too_large" });
      return;
    }
    // The place provider could not be reached or refused the request.
    if (isProviderError(err)) {
      res.status(502).json({ error: err instanceof PlaceProviderError ? "Places are not available right now" : "Travel times are not available right now" });
      return;
    }
    if (err instanceof LimitReached) {
      res.status(409).json({ error: LIMIT_MESSAGES[err.what], code: "limit_reached" });
      return;
    }
    // A request the body parser refused (bad JSON, too large): the client's mistake, said without the detail.
    const status = (err as { status?: number }).status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      res.status(status).json({ error: status === 413 ? "The request is too large" : "Invalid request" });
      return;
    }
    // Anything else: logged here, and never sent to the caller (Express's own handler would send the
    // stack unless NODE_ENV is "production").
    console.error(err);
    if (res.headersSent) {
      next(err);
      return;
    }
    res.status(500).json({ error: "Internal error" });
  });

  return app;
}
