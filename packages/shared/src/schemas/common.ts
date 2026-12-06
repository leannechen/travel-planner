import { z } from "zod";

// Fields that several schemas share. Not exported from the package, except MAX_NIGHTS.
export const title = z.string().trim().min(1, "Title is required").max(200);

export const MAX_NIGHTS = 365;
export const nightsField = z.number().int().min(1).max(MAX_NIGHTS).nullable();

export const todoText = z.string().trim().min(1, "Todo text is required").max(500);
