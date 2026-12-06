import { createNoteInputSchema, restoreNoteInputSchema, updateNoteInputSchema } from "@travel-planner/shared";
import express from "express";
import { z } from "zod";
import type { AppContext } from "../app-context";
import { tripParamsSchema } from "../http";
import { addNote, deleteNote, restoreNote, updateNote } from "./notes.service";

const noteParamsSchema = z.object({ tripId: z.uuid(), noteId: z.uuid() });

export function notesRoutes(ctx: AppContext): express.Router {
  const { db } = ctx;
  const router = express.Router();

  router.post("/trips/:tripId/notes", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    const input = createNoteInputSchema.parse(req.body);
    const result = await addNote(db, res.locals.userId, tripId, input);
    if (!result) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    res.status(201).json(result);
  });

  router.post("/trips/:tripId/notes/restore", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    const input = restoreNoteInputSchema.parse(req.body);
    const result = await restoreNote(db, res.locals.userId, tripId, input);
    if (!result) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }
    if (result === "exists") {
      res.status(409).json({ error: "That Note already exists" });
      return;
    }
    res.status(201).json(result);
  });

  router.patch("/trips/:tripId/notes/:noteId", async (req, res) => {
    const { tripId, noteId } = noteParamsSchema.parse(req.params);
    const input = updateNoteInputSchema.parse(req.body);
    const result = await updateNote(db, res.locals.userId, tripId, noteId, input);
    if (!result) {
      res.status(404).json({ error: "Note not found" });
      return;
    }
    res.json(result);
  });

  router.delete("/trips/:tripId/notes/:noteId", async (req, res) => {
    const { tripId, noteId } = noteParamsSchema.parse(req.params);
    if (!(await deleteNote(db, res.locals.userId, tripId, noteId))) {
      res.status(404).json({ error: "Note not found" });
      return;
    }
    res.status(204).end();
  });

  return router;
}
