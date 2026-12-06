import { createEventInputSchema, deletedEventSchema, holdingAreaSchema, MAX_IMAGE_BYTES, MAX_STORED_IMAGES, showsOpeningHours, updateEventInputSchema } from "@travel-planner/shared";
import express from "express";
import { z } from "zod";
import type { AppContext } from "../app-context";
import { dayParamsSchema, tripParamsSchema } from "../http";
import { fetchOpeningHours } from "../places/places";
import { takeUsage } from "../quota/usage";
import { canEditTrip } from "../trips/access";
import { findEventImage, removeEventImage, setEventImage } from "./event-images.service";
import { addEvent, addHeldEvent, deleteEvent, findEventPlace, restoreEvent, setOpeningHours, updateEvent } from "./events.service";
import { prepareImage } from "./images";
import { mediaResponses } from "./media-responses";

const eventIdParamsSchema = z.object({ tripId: z.uuid(), eventId: z.uuid() });
const areaParamsSchema = z.object({ tripId: z.uuid(), area: holdingAreaSchema });

const UNKNOWN_PLACE = "That place is not known";
const LODGING_ERROR = "A Lodging needs at least one night, and every night must fall on a Day of the Trip";

export function eventsRoutes(ctx: AppContext): express.Router {
  const { db, images, callerOf, depsFor, syncTripLegs, unknownPlace } = ctx;
  const { sendImage, sendPlacePhoto } = mediaResponses(ctx);
  const router = express.Router();

  router.post("/trips/:tripId/days/:dayId/events", async (req, res) => {
    const { tripId, dayId } = dayParamsSchema.parse(req.params);
    const input = createEventInputSchema.parse(req.body);
    if (!(await canEditTrip(db, res.locals.userId, tripId))) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (await unknownPlace(req, res, input.placeId, input.destinationId)) {
      res.status(400).json({ error: UNKNOWN_PLACE });
      return;
    }
    const event = await addEvent(db, res.locals.userId, tripId, dayId, input);
    if (!event) {
      res.status(404).json({ error: "Day not found" });
      return;
    }
    if (event === "invalid-lodging") {
      res.status(400).json({ error: LODGING_ERROR });
      return;
    }
    await syncTripLegs(req, res, tripId);
    res.status(201).json(event);
  });

  router.post("/trips/:tripId/:area/events", async (req, res) => {
    const { tripId, area } = areaParamsSchema.parse(req.params);
    const input = createEventInputSchema.parse(req.body);
    if (!(await canEditTrip(db, res.locals.userId, tripId))) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (await unknownPlace(req, res, input.placeId, input.destinationId)) {
      res.status(400).json({ error: UNKNOWN_PLACE });
      return;
    }
    const event = await addHeldEvent(db, res.locals.userId, tripId, area, input);
    if (!event) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (event === "invalid-lodging") {
      res.status(400).json({ error: "A Lodging needs at least one night" });
      return;
    }
    res.status(201).json(event);
  });

  router.patch("/trips/:tripId/events/:eventId", async (req, res) => {
    const { tripId, eventId } = eventIdParamsSchema.parse(req.params);
    const input = updateEventInputSchema.parse(req.body);
    if (!(await canEditTrip(db, res.locals.userId, tripId))) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (await unknownPlace(req, res, input.placeId, input.destinationId)) {
      res.status(400).json({ error: UNKNOWN_PLACE });
      return;
    }
    const result = await updateEvent(db, res.locals.userId, tripId, eventId, input);
    if (!result) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    if (result === "invalid-day") {
      res.status(400).json({ error: "The Day is not in this Trip" });
      return;
    }
    if (result === "invalid-lodging") {
      res.status(400).json({ error: LODGING_ERROR });
      return;
    }
    await syncTripLegs(req, res, tripId);
    res.json(result);
  });

  // Turns opening hours on: fetches the hours of the Event's place and keeps the choice on the Event.
  // `hours` is null when the provider has none, and the choice stays off.
  router.put("/trips/:tripId/events/:eventId/opening-hours", async (req, res) => {
    const { tripId, eventId } = eventIdParamsSchema.parse(req.params);
    const found = await findEventPlace(db, res.locals.userId, tripId, eventId);
    if (!found) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    if (!showsOpeningHours(found.kind) || !found.placeId) {
      res.status(400).json({ error: "Opening hours need an Attraction or Meal with a location" });
      return;
    }
    const hours = await fetchOpeningHours(db, depsFor(req, res).places, found.placeId);
    const event = await setOpeningHours(db, res.locals.userId, tripId, eventId, hours !== undefined, found.placeId);
    if (!event) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    // The hours are for the place asked about; if the place changed meanwhile the choice stayed off.
    res.json({ event, hours: event.openingHoursOn ? (hours ?? null) : null });
  });

  router.delete("/trips/:tripId/events/:eventId/opening-hours", async (req, res) => {
    const { tripId, eventId } = eventIdParamsSchema.parse(req.params);
    const event = await setOpeningHours(db, res.locals.userId, tripId, eventId, false);
    if (!event) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    res.json(event);
  });

  router.get("/trips/:tripId/events/:eventId/place-photo", async (req, res) => {
    const { tripId, eventId } = eventIdParamsSchema.parse(req.params);
    const found = await findEventPlace(db, res.locals.userId, tripId, eventId);
    if (!found) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    await sendPlacePhoto(req, res, found);
  });

  router.get("/trips/:tripId/events/:eventId/image", async (req, res) => {
    const { tripId, eventId } = eventIdParamsSchema.parse(req.params);
    await sendImage(res, await findEventImage(db, res.locals.userId, tripId, eventId));
  });

  // The body is the file itself, whatever type the sender says: what it really is is checked.
  // Counted before the file is read, so a refused upload costs the server nothing; one for an Event
  // that is not the caller's counts too, but only against the caller's own shares.
  const countUpload: express.RequestHandler = async (req, res, next) => {
    await takeUsage(db, callerOf(req, res), "upload");
    next();
  };
  router.put("/trips/:tripId/events/:eventId/image", countUpload, express.raw({ type: () => true, limit: MAX_IMAGE_BYTES }), async (req, res) => {
    const { tripId, eventId } = eventIdParamsSchema.parse(req.params);
    if (!(await findEventPlace(db, res.locals.userId, tripId, eventId))) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    const image = Buffer.isBuffer(req.body) && req.body.length > 0 ? await prepareImage(req.body) : undefined;
    if (!image) {
      res.status(415).json({ error: "Choose a JPEG, PNG or WebP picture", code: "image_type" });
      return;
    }
    const event = await setEventImage(db, images, res.locals.userId, tripId, eventId, image, MAX_STORED_IMAGES);
    if (event === "limit") {
      // The Owner's share is used up; the Owner, not an Editor, has to make room.
      res.status(429).json({ error: "This Trip's owner has reached the limit of stored pictures. A picture has to be removed first.", code: "image_count_limit" });
      return;
    }
    if (!event) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    res.json(event);
  });

  router.delete("/trips/:tripId/events/:eventId/image", async (req, res) => {
    const { tripId, eventId } = eventIdParamsSchema.parse(req.params);
    const event = await removeEventImage(db, images, res.locals.userId, tripId, eventId);
    if (!event) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    res.json(event);
  });

  router.delete("/trips/:tripId/events/:eventId", async (req, res) => {
    const { tripId, eventId } = eventIdParamsSchema.parse(req.params);
    const gone: { imageKey?: string } = {};
    const result = await deleteEvent(db, res.locals.userId, tripId, eventId, gone);
    if (!result) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    // The file goes with the Event; undo brings the Event back without it.
    if (gone.imageKey) await images.delete(gone.imageKey);
    await syncTripLegs(req, res, tripId);
    res.json(result);
  });

  router.post("/trips/:tripId/events/restore", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    const input = deletedEventSchema.parse(req.body);
    if (!(await canEditTrip(db, res.locals.userId, tripId))) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    // The snapshot comes from the browser: its places must be ones the provider knows, as for a new Event.
    if (await unknownPlace(req, res, input.event.placeId, input.event.destinationId)) {
      res.status(400).json({ error: UNKNOWN_PLACE });
      return;
    }
    const result = await restoreEvent(db, res.locals.userId, tripId, input);
    if (!result) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (result === "exists") {
      res.status(409).json({ error: "That Event already exists" });
      return;
    }
    if (result === "invalid") {
      res.status(400).json({ error: "The Event cannot be restored with these Todos" });
      return;
    }
    await syncTripLegs(req, res, tripId);
    res.status(201).json(result);
  });

  return router;
}
