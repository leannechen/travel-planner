import { z } from "zod";
import { nightsField, title } from "./common";
import { placeIdSchema } from "./place";
import { todoSchema } from "./todo";

// Minutes from 00:00 of the Day. An Event may run past midnight; the axis cuts it off there.
// One minute short of a day, so a Transport event never arrives at its own departure time.
export const MAX_DURATION_MINUTES = 1439;
const startMinute = z.number().int().min(0).max(1439);
const durationMinutes = z.number().int().min(1).max(MAX_DURATION_MINUTES);

export const DEFAULT_START_MINUTE = 9 * 60;
export const DEFAULT_DURATION_MINUTES = 60;

export const EVENT_KINDS = ["attraction", "meal", "lodging", "transport"] as const;
export const TRANSPORT_LABELS = ["flight", "train", "ferry", "bus", "other"] as const;
export const kindSchema = z.enum(EVENT_KINDS);
export const transportLabelSchema = z.enum(TRANSPORT_LABELS);

// Description, contacts and the booking link. Values are trimmed and a blank one means none.
export const MAX_DESCRIPTION_LENGTH = 10000;
const blankToNull = (value: string) => (value === "" ? null : value);
const optionalText = (max: number) => z.string().trim().max(max).transform(blankToNull).nullable();
export const isWebUrl = (value: string) => /^https?:\/\//i.test(value) && URL.canParse(value);
const optionalWebUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => value === "" || isWebUrl(value), "Enter a link starting with http:// or https://")
  .transform(blankToNull)
  .nullable();
const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .refine((value) => value === "" || z.email().safeParse(value).success, "Enter a valid email address")
  .transform(blankToNull)
  .nullable();
export const detailSchemas = {
  description: optionalText(MAX_DESCRIPTION_LENGTH),
  phone: optionalText(50),
  email: optionalEmail,
  website: optionalWebUrl,
  bookingUrl: optionalWebUrl,
};

// Where an Event is outside any Day (PRD §4).
export const HOLDING_AREAS = ["backlog", "archive"] as const;
export const holdingAreaSchema = z.enum(HOLDING_AREAS);
export type HoldingArea = z.infer<typeof holdingAreaSchema>;
export const isHoldingArea = (place: string): place is HoldingArea => (HOLDING_AREAS as readonly string[]).includes(place);

// An Event is either on a Day (`dayId`) or in a holding area (`holding`), never both. In a holding
// area its start time is not shown; the last one is kept so scheduling it again starts from there.
export const eventSchema = z.object({
  id: z.uuid(),
  dayId: z.uuid().nullable(),
  holding: holdingAreaSchema.nullable(),
  kind: kindSchema,
  title,
  startMinute,
  durationMinutes,
  // Only meaningful for Transport, but kept when the kind changes so switching back restores it.
  transportLabel: transportLabelSchema.nullable(),
  // Lodging only, also kept when the kind changes. Check-in and check-out times are display only.
  nights: nightsField,
  checkInMinute: startMinute.nullable(),
  checkOutMinute: startMinute.nullable(),
  ...detailSchemas,
  // The Event's place (a Transport event's departure place) and, for Transport only, its
  // destination. Both are optional and kept when the kind changes.
  placeId: placeIdSchema.nullable(),
  destinationId: placeIdSchema.nullable(),
  // Whether the user asked for the place's opening hours (PRD §3.5). Only this choice is kept on
  // the Event; the hours are read through the place cache. Turned off when the place changes.
  openingHoursOn: z.boolean(),
  // The id of the Event's uploaded image, or null. The file is read at `.../image`; a new image gets a
  // new id, so a changed id is what tells a page its copy is old.
  imageId: z.uuid().nullable(),
  // True once the user took the image off: the place's Google photo is then not shown either, until
  // "Use place photo" clears it (step 41). An upload does not change it; a new place keeps it.
  placePhotoHidden: z.boolean(),
});

// What an uploaded Event image may be (step 39): JPEG, PNG or WebP, at most this many bytes as sent.
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const isImageType = (type: string): type is (typeof IMAGE_TYPES)[number] => (IMAGE_TYPES as readonly string[]).includes(type);

export const createEventInputSchema = z.object({
  title,
  kind: kindSchema.default("attraction"),
  transportLabel: transportLabelSchema.nullable().default(null),
  nights: nightsField.default(null),
  checkInMinute: startMinute.nullable().default(null),
  checkOutMinute: startMinute.nullable().default(null),
  description: detailSchemas.description.default(null),
  phone: detailSchemas.phone.default(null),
  email: detailSchemas.email.default(null),
  website: detailSchemas.website.default(null),
  bookingUrl: detailSchemas.bookingUrl.default(null),
  placeId: placeIdSchema.nullable().default(null),
  destinationId: placeIdSchema.nullable().default(null),
  placePhotoHidden: z.boolean().default(false),
  startMinute: startMinute.default(DEFAULT_START_MINUTE),
  durationMinutes: durationMinutes.default(DEFAULT_DURATION_MINUTES),
});

export const updateEventInputSchema = z
  .object({
    title: title.optional(),
    kind: kindSchema.optional(),
    transportLabel: transportLabelSchema.nullable().optional(),
    nights: nightsField.optional(),
    checkInMinute: startMinute.nullable().optional(),
    checkOutMinute: startMinute.nullable().optional(),
    description: detailSchemas.description.optional(),
    phone: detailSchemas.phone.optional(),
    email: detailSchemas.email.optional(),
    website: detailSchemas.website.optional(),
    bookingUrl: detailSchemas.bookingUrl.optional(),
    placeId: placeIdSchema.nullable().optional(),
    destinationId: placeIdSchema.nullable().optional(),
    placePhotoHidden: z.boolean().optional(),
    // Moves the Event onto a Day, or into a holding area; not both.
    dayId: z.uuid().optional(),
    area: holdingAreaSchema.optional(),
    startMinute: startMinute.optional(),
    durationMinutes: durationMinutes.optional(),
  })
  .refine((input) => Object.values(input).some((v) => v !== undefined), {
    message: "Provide at least one field to change",
  })
  .refine((input) => input.dayId === undefined || input.area === undefined, {
    message: "Give a Day or a holding area, not both",
  });

export type UpdateEventInput = z.infer<typeof updateEventInputSchema>;

// A deleted Event with its Todos as they were; also what restoring it (undo) sends back.
export const deletedEventSchema = z.object({ event: eventSchema, todos: z.array(todoSchema) });
export type DeletedEvent = z.infer<typeof deletedEventSchema>;

export type Event = z.infer<typeof eventSchema>;
export type CreateEventInput = z.infer<typeof createEventInputSchema>;
