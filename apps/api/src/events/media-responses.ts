import type express from "express";
import type { AppContext } from "../app-context";
import { getPlacePhoto } from "../places/places";

// The responses that send an Event's picture, for those who edit the Trip and for its Viewers.
export function mediaResponses(ctx: AppContext) {
  const { db, images, depsFor } = ctx;

  // Sends a stored image, or 404. The browser keeps it only while the server says it is still the
  // same one (the ETag), so a replaced or removed image, or a link turned off, is never shown stale.
  const sendImage = async (res: express.Response, found: { key: string; contentType: string } | undefined) => {
    const bytes = found && (await images.get(found.key));
    if (!found || !bytes) {
      res.status(404).json({ error: "Image not found" });
      return;
    }
    res.set({ "Content-Type": found.contentType, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-cache" });
    res.send(bytes);
  };

  // Answers with the place's Google photo, or 404 when there is nothing to show. Only the Event's own
  // place is asked about, so the key cannot be used to look up any place. The address is short-lived.
  // The photo is the default only: an upload comes first and taking the image off hides it, so neither
  // is looked up (which would also cost a Google request for nothing).
  const sendPlacePhoto = async (req: express.Request, res: express.Response, found: { placeId: string | null; imageId: string | null; placePhotoHidden: boolean } | undefined) => {
    const photo = found?.placeId && !found.imageId && !found.placePhotoHidden ? await getPlacePhoto(db, depsFor(req, res).places, found.placeId) : undefined;
    if (!photo) {
      res.status(404).json({ error: "No place photo", code: "no_place_photo" });
      return;
    }
    res.set("Cache-Control", "private, no-store");
    res.json(photo);
  };

  return { sendImage, sendPlacePhoto };
}
