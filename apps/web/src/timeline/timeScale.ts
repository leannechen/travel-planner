import { SNAP_MINUTES } from "@travel-planner/shared";

// How tall an hour is on a Day's timeline; every pixel/minute conversion uses it.
export const PX_PER_HOUR = 64;
export const SNAP_PX = (PX_PER_HOUR * SNAP_MINUTES) / 60;

// The minutes a Day's timeline shows.
export type Range = { startMinute: number; endMinute: number };

export const toPx = (minutes: number) => (minutes / 60) * PX_PER_HOUR;
