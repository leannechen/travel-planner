// Usage limits: how much one user, Trip or IP address may do or keep (per minute, per day, or in
// total). The sizes of what is saved (MAX_NIGHTS, MAX_NOTE_LENGTH...) are next to their schemas.

// Uploads (plan step 45): how often a picture may be sent, and how many a user may keep. Replacing a
// picture does not add to the count; deleting one, or its Event, gives it back.
export const UPLOAD_LIMITS = { perMinute: { user: 10, ip: 30 }, perDay: { account: 200, guest: 40, ip: 400 } } as const;
export const MAX_STORED_IMAGES = { account: 300, guest: 30 } as const;
// How many Trips a user owns at most (a guest has fewer). Per Trip, the limits are the MAX_SEED_* in schemas/seed.ts.
export const MAX_TRIPS = { account: 200, guest: 20 } as const;

// Backup imports an account may start a day (UTC), counted before the file is read.
export const IMPORT_DAILY_ATTEMPTS = 20;
// Backup imports the API reads at the same moment. A file can be over 100 MB and is held in memory
// while it is read, so more than a few at once could use up the server's memory.
export const MAX_CONCURRENT_IMPORTS = 2;

// Paid Google calls (plan step 33). Every call that reaches Google counts, an answer from the cache
// does not. A call counts for the user (an account or a guest session) and for the IP address, and
// is refused when either has used its share: the IP's share stops a guest who keeps making new
// sessions. Searches (typed in the Location field) and lookups (place details, opening hours,
// photos, travel times) have separate shares; searches also have one per minute.
export const SEARCH_LIMITS = { perMinute: { user: 30, ip: 60 }, perDay: { account: 300, guest: 100, ip: 500 } } as const;
export const LOOKUP_LIMITS = { perDay: { account: 1000, guest: 200, ip: 1500 } } as const;

// Anything that sends email (plan step 44), so the app cannot be used to mail arbitrary addresses.
// Every invitation counts, also one asked for again or withdrawn later, for the Owner, for the Trip
// and for the IP address; the verification email can be asked for again a few times a day.
export const INVITE_LIMITS = { perDay: { user: 20, trip: 20, ip: 50 } } as const;
export const RESEND_LIMITS = { perDay: { user: 5, ip: 20 } } as const;

// AI generation (PRD §7, ADR 0008). A logged-in user may start this many a day (UTC); a generation
// that failed does not count unless the model answered, but all attempts together are capped too.
export const AI_DAILY_LIMIT = 3;
export const AI_DAILY_ATTEMPTS = 10;
