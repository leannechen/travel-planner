import { z } from "zod";
import { todoText } from "./common";

// A to-do item of a Trip (`eventId` null) or of one Event.
export const todoSchema = z.object({
  id: z.uuid(),
  eventId: z.uuid().nullable(),
  text: todoText,
  done: z.boolean(),
  createdBy: z.uuid(),
});
export type Todo = z.infer<typeof todoSchema>;

export const createTodoInputSchema = z.object({ text: todoText, eventId: z.uuid().nullable().default(null) });
export const updateTodoInputSchema = z
  .object({ text: todoText.optional(), done: z.boolean().optional() })
  .refine((input) => input.text !== undefined || input.done !== undefined, {
    message: "Provide at least one field to change",
  });
export type CreateTodoInput = z.infer<typeof createTodoInputSchema>;
export type UpdateTodoInput = z.infer<typeof updateTodoInputSchema>;
