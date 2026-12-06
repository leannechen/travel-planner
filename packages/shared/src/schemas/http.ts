import { z } from "zod";

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

// Who the request acts as: an account, or an anonymous guest session (PRD §8).
export const meSchema = z.object({ id: z.uuid(), guest: z.boolean() });
export type Me = z.infer<typeof meSchema>;
