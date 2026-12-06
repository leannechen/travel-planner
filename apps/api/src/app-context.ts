import type express from "express";
import type { Db } from "./db/client";
import type { ImageStore } from "./events/images";
import type { LegDeps } from "./legs/legs";
import type { PlaceProvider } from "./places/places";
import type { Caller } from "./quota/usage";
import type { LiveHub } from "./sharing/live";

// What createApp hands every feature's routes: the stores and providers, and the helpers that count
// a request's provider calls against its caller's usage limits.
export type AppContext = {
  db: Db;
  images: ImageStore;
  live: LiveHub;
  // The place provider itself, not counted against anyone's limits.
  places: PlaceProvider;
  // The app's locals, where tests find work still in progress.
  locals: Record<string, unknown>;
  // Who a request is counted for by the usage limits (plan step 33); before authentication only the
  // IP address is known.
  callerOf(req: express.Request, res: express.Response): Caller;
  // The providers with every call that reaches them counted first by `use`.
  metered(use: (kind: "search" | "lookup") => Promise<void>): LegDeps;
  // The providers as one request uses them: every call counts against the caller's limits, and one
  // over a limit throws a UsageLimitError instead.
  depsFor(req: express.Request, res: express.Response): LegDeps;
  // After Events or Days change: Legs between Events that are no longer adjacent go, and Legs whose
  // places changed are calculated again.
  syncTripLegs(req: express.Request, res: express.Response, tripId: string): Promise<void>;
  // Whether any of the ids an Event refers to is a place the provider does not know.
  unknownPlace(req: express.Request, res: express.Response, ...ids: (string | null | undefined)[]): Promise<boolean>;
};
