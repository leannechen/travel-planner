import { inviteEditorInputSchema, setShareLinkInputSchema } from "@travel-planner/shared";
import { eq } from "drizzle-orm";
import express from "express";
import { z } from "zod";
import type { AppContext } from "../app-context";
import { users } from "../db/schema";
import { mediaResponses } from "../events/media-responses";
import { getOpeningHours, getPlaces } from "../places/places";
import { idsQuerySchema, tripParamsSchema } from "../http";
import { takeUsage } from "../quota/usage";
import { acceptInvitation, getSharing, inviteEditor, ownsTrip, previewInvitation, removeEditor, revokeInvitation, setShareLink, type InvitationMailer } from "./sharing";
import { findSharedEventImage, findSharedEventPlace, getSharedTrip, sharedPlaceIds } from "./shared-trip.service";

const invitationParamsSchema = z.object({ token: z.string().min(1).max(200) });
const editorParamsSchema = z.object({ tripId: z.uuid(), editorId: z.uuid() });
const invitationIdParamsSchema = z.object({ tripId: z.uuid(), invitationId: z.uuid() });

// What is open before login: an invitation's preview and the Trip behind a share link.
export function publicSharingRoutes(ctx: AppContext): express.Router {
  const { db, depsFor } = ctx;
  const { sendImage, sendPlacePhoto } = mediaResponses(ctx);
  const router = express.Router();

  // The invitation page is shown before login, to whoever holds the link (its token is the secret).
  router.get("/invitations/:token", async (req, res) => {
    const { token } = invitationParamsSchema.parse(req.params);
    const preview = await previewInvitation(db, token);
    if (!preview) {
      res.status(404).json({ error: "This invitation is not valid any more", code: "invitation_not_found" });
      return;
    }
    res.json(preview);
  });

  // What a Viewer opens (PRD §8): no login, only the Trip behind a share link that is on.
  const shareParamsSchema = z.object({ token: z.string().min(1).max(200) });
  router.get("/shared/:token", async (req, res) => {
    const { token } = shareParamsSchema.parse(req.params);
    const trip = await getSharedTrip(db, token);
    if (trip === "off") {
      res.status(404).json({ error: "This link is turned off", code: "link_off" });
    } else if (!trip) {
      res.status(404).json({ error: "This link does not lead to a Trip", code: "link_not_found" });
    } else {
      res.json(trip);
    }
  });

  router.get("/shared/:token/places", async (req, res) => {
    const { token } = shareParamsSchema.parse(req.params);
    const { ids, lang } = idsQuerySchema.parse(req.query);
    res.json({ places: await getPlaces(db, depsFor(req, res).places, await sharedPlaceIds(db, token, ids), new Date(), lang) });
  });

  router.get("/shared/:token/opening-hours", async (req, res) => {
    const { token } = shareParamsSchema.parse(req.params);
    const { ids } = idsQuerySchema.parse(req.query);
    res.json({ openingHours: Object.fromEntries(await getOpeningHours(db, depsFor(req, res).places, await sharedPlaceIds(db, token, ids))) });
  });

  router.get("/shared/:token/events/:eventId/image", async (req, res) => {
    const { token } = shareParamsSchema.parse(req.params);
    const { eventId } = z.object({ eventId: z.uuid() }).parse(req.params);
    await sendImage(res, await findSharedEventImage(db, token, eventId));
  });

  router.get("/shared/:token/events/:eventId/place-photo", async (req, res) => {
    const { token } = shareParamsSchema.parse(req.params);
    const { eventId } = z.object({ eventId: z.uuid() }).parse(req.params);
    await sendPlacePhoto(req, res, await findSharedEventPlace(db, token, eventId));
  });

  return router;
}

// Invitations, Editors and the share link, for a logged-in caller.
export function sharingRoutes(ctx: AppContext, { mailer, appOrigin }: { mailer: InvitationMailer; appOrigin: string }): express.Router {
  const { db, live, callerOf } = ctx;
  const router = express.Router();

  // Accepting an invitation needs an account whose verified email is the invited one.
  router.post("/invitations/:token/accept", async (req, res) => {
    const { token } = invitationParamsSchema.parse(req.params);
    if (!res.locals.accountId) {
      res.status(401).json({ error: "Log in first", code: "no_session" });
      return;
    }
    const result = await acceptInvitation(
      db,
      { userId: res.locals.userId, email: res.locals.email, emailVerified: res.locals.emailVerified },
      token,
    );
    if (typeof result === "object") {
      res.json(result);
    } else if (result === "not-found") {
      res.status(404).json({ error: "This invitation is not valid any more", code: "invitation_not_found" });
    } else if (result === "wrong-account") {
      res.status(403).json({ error: "This invitation is for another account", code: "wrong_account" });
    } else {
      res.status(403).json({ error: "Verify your email address first", code: "email_not_verified" });
    }
  });

  // Sharing is for accounts (a guest logs in first, PRD §8) and the Owner's: an Editor's Trip
  // answers 404 as if it were not theirs.
  const accountOnly: express.RequestHandler = (_req, res, next) => {
    if (res.locals.accountId) next();
    else res.status(401).json({ error: "Log in first", code: "no_session" });
  };
  router.use("/trips/:tripId/sharing", accountOnly);
  router.use("/trips/:tripId/link", accountOnly);
  router.use("/trips/:tripId/invitations", accountOnly);
  router.use("/trips/:tripId/editors", accountOnly);
  router.get("/trips/:tripId/sharing", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    const sharing = await getSharing(db, res.locals.userId, tripId);
    if (!sharing) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    res.json(sharing);
  });

  router.put("/trips/:tripId/link", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    const { enabled } = setShareLinkInputSchema.parse(req.body);
    const link = await setShareLink(db, res.locals.userId, tripId, enabled);
    if (!link) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    // Viewers already reading the Trip are cut off.
    if (!enabled) live.kickViewers(tripId);
    res.json(link);
  });

  router.post("/trips/:tripId/invitations", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    const { email } = inviteEditorInputSchema.parse(req.body);
    // Every invitation counts, also one for an address that turns out to be the Owner's or an
    // Editor's. The Trip's own share is counted only for its Owner, so a stranger cannot use it up.
    if (!(await ownsTrip(db, res.locals.userId, tripId))) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    await takeUsage(db, { ...callerOf(req, res), tripId }, "invite");
    const result = await inviteEditor(db, res.locals.userId, tripId, email, res.locals.email);
    if (!result) {
      res.status(404).json({ error: "Trip not found" });
    } else if (result === "owner") {
      res.status(409).json({ error: "That is your own address", code: "own_address" });
    } else if (result === "editor") {
      res.status(409).json({ error: "That person can already edit this Trip", code: "already_editor" });
    } else {
      const [inviter] = await db.select({ email: users.email }).from(users).where(eq(users.id, res.locals.userId));
      await mailer.send({
        to: result.invitation.email,
        inviterEmail: inviter?.email ?? null,
        tripTitle: result.tripTitle,
        link: `${appOrigin}/?invite=${result.invitation.token}`,
      });
      res.status(201).json(result.invitation);
    }
  });

  router.delete("/trips/:tripId/invitations/:invitationId", async (req, res) => {
    const { tripId, invitationId } = invitationIdParamsSchema.parse(req.params);
    if (!(await revokeInvitation(db, res.locals.userId, tripId, invitationId))) {
      res.status(404).json({ error: "Invitation not found" });
      return;
    }
    res.status(204).end();
  });

  router.delete("/trips/:tripId/editors/:editorId", async (req, res) => {
    const { tripId, editorId } = editorParamsSchema.parse(req.params);
    if (!(await removeEditor(db, res.locals.userId, tripId, editorId))) {
      res.status(404).json({ error: "Editor not found" });
      return;
    }
    live.kick(tripId, editorId);
    res.status(204).end();
  });

  return router;
}
