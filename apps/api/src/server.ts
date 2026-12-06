import { createApp } from "./app";
import { listenLive } from "./sharing/live";
import { authSettingsFromEnv, verifierFromEnv } from "./auth/auth";
import { createDb, runMigrations } from "./db/client";
import { failInterruptedGenerations } from "./generation/generations";
import { pruneGuests } from "./auth/guests";
import { imageStoreFromEnv } from "./events/images";
import { pruneUsage } from "./quota/usage";

const port = Number(process.env.PORT ?? 3001);
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is not set");
// A wrong login setup must stop the start before anything touches the database.
const auth = verifierFromEnv();
if (!authSettingsFromEnv()) console.warn("AUTH0_DOMAIN is not set: accepting fake tokens (development only)");

// Migrations need a direct connection: on Neon, DATABASE_URL goes through the pooler (PgBouncer in
// transaction mode), so they use DATABASE_URL_UNPOOLED when it is set.
const migrationDb = createDb(process.env.DATABASE_URL_UNPOOLED ?? databaseUrl);
await runMigrations(migrationDb.db);
await migrationDb.pool.end();

const { db } = createDb(databaseUrl);
await failInterruptedGenerations(db);
// Counts of past days are not needed any more.
await pruneUsage(db);
setInterval(() => void pruneUsage(db).catch((err: unknown) => console.error("Could not prune usage counts", err)), 60 * 60 * 1000).unref();

// Guests unseen for a month go with their Trips and images; checked at start and then daily.
const images = imageStoreFromEnv();
const removeStaleGuests = () =>
  pruneGuests(db, images)
    .then((count) => count > 0 && console.log(`Removed ${count} guest(s) unseen for a month`))
    .catch((err: unknown) => console.error("Could not remove stale guests", err));
await removeStaleGuests();
setInterval(() => void removeStaleGuests(), 24 * 60 * 60 * 1000).unref();

listenLive(createApp(db, { auth, images }), port, () => {
  console.log(`API listening on http://localhost:${port}`);
});
