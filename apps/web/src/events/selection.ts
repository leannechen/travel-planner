import type { Event, EventFields } from "@travel-planner/shared";

// `dayId` is a Day id, or "backlog" or "archive" for an Event outside any Day.
export type Draft = { dayId: string; startMinute: number; durationMinutes: number; kind?: Event["kind"] };

// What the Event panel shows: an existing Event, or a new Event that is not saved yet.
// `quiet`: chosen with the keyboard, so the panel must not take the focus.
// `restored`: the typed fields kept across a login redirect, for the panel to start with.
export type Selection = { tripId: string; eventId: string; quiet?: boolean; restored?: EventFields } | { tripId: string; draft: Draft; restored?: EventFields };
