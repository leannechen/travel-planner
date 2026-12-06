import { z } from "zod";

export const MAX_NOTE_LENGTH = 20000;

// A standalone Markdown entry of a Trip's notes list (PRD §5.1). `updatedAt` is when its text was
// last edited; pinning does not change it.
export const noteSchema = z.object({
  id: z.uuid(),
  body: z.string().max(MAX_NOTE_LENGTH),
  pinned: z.boolean(),
  updatedAt: z.iso.datetime(),
});
export type Note = z.infer<typeof noteSchema>;

// A Note always has some text: a new one is not saved until something is typed, and a Note
// that is emptied is deleted (PRD §5.1).
const noteBody = z.string().max(MAX_NOTE_LENGTH).refine((v) => v.trim() !== "", "A Note needs some text");
export const createNoteInputSchema = z.object({ body: noteBody });
export const updateNoteInputSchema = z
  .object({ body: noteBody.optional(), pinned: z.boolean().optional() })
  .refine((input) => input.body !== undefined || input.pinned !== undefined, {
    message: "Provide at least one field to change",
  });
export type CreateNoteInput = z.infer<typeof createNoteInputSchema>;
export type UpdateNoteInput = z.infer<typeof updateNoteInputSchema>;

// Putting a deleted Note back (undo): the Note as it was, with its id and edit time, so its place
// in the list is kept.
export const restoreNoteInputSchema = z.object({ note: noteSchema.extend({ body: noteBody }) });
export type RestoreNoteInput = z.infer<typeof restoreNoteInputSchema>;
