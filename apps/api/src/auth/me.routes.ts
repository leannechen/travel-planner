import { MAX_STORED_IMAGES, type Me } from "@travel-planner/shared";
import express from "express";
import { z } from "zod";
import type { AppContext } from "../app-context";
import { takeUsage } from "../quota/usage";
import { IdentityAdminError, type IdentityAdmin } from "../sharing/sharing";
import { GUEST_HEADER, mergeGuest } from "./auth";

// Who the caller is, and what they can do with their account.
export function meRoutes(ctx: AppContext, { identityAdmin }: { identityAdmin: IdentityAdmin }): express.Router {
  const { db, images, live, callerOf } = ctx;
  const router = express.Router();

  router.get("/me", (_req, res) => {
    const body: Me = { id: res.locals.userId, guest: !res.locals.accountId };
    res.json(body);
  });

  // After login: the guest session's Trips are added to the account (nothing is overwritten). The
  // request carries the account token and the guest id the browser kept; asking again does nothing.
  router.post("/me/merge-guest", async (req, res) => {
    if (!res.locals.accountId) {
      res.status(401).json({ error: "Log in first", code: "no_session" });
      return;
    }
    const guestToken = z.uuid().safeParse(req.header(GUEST_HEADER));
    const { guestId, tripIds } = guestToken.success ? await mergeGuest(db, images, res.locals.accountId, guestToken.data, MAX_STORED_IMAGES) : { guestId: undefined, tripIds: [] };
    // The guest is gone, and so is their access: a page that still has one of these Trips open on
    // the guest id would go on hearing about changes to the account's Trip.
    if (guestId) for (const tripId of tripIds) live.kick(tripId, guestId);
    res.json({ merged: tripIds.length });
  });

  router.post("/me/resend-verification", async (req, res) => {
    if (!res.locals.sub) {
      res.status(401).json({ error: "Log in first", code: "no_session" });
      return;
    }
    // Counted before Auth0 is asked, so a failing call uses the share too.
    await takeUsage(db, callerOf(req, res), "resend");
    try {
      await identityAdmin.resendVerification(res.locals.sub);
    } catch (err) {
      if (!(err instanceof IdentityAdminError)) throw err;
      res.status(502).json({ error: "The verification email could not be sent. Try again in a moment." });
      return;
    }
    res.status(204).end();
  });

  return router;
}
