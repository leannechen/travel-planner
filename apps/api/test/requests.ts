import { eq } from "drizzle-orm";
import { tripSchema } from "@travel-planner/shared";
import { days } from "../src/db/schema";
import type { startTestApp } from "./test-app";

type TestApp = Awaited<ReturnType<typeof startTestApp>>;

// Requests the route tests make again and again, to the app `current` returns when they run.
export function requestsTo(current: () => TestApp) {
  function post(path: string, body: unknown) {
    return fetch(`${current().baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async function createTrip(title: string) {
    const res = await post("/api/trips", { title });
    return { res, trip: tripSchema.parse(await res.json()) };
  }

  function send(method: "PUT" | "DELETE" | "PATCH", path: string, body?: unknown) {
    return fetch(`${current().baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  // Creates a Trip with `count` Days and returns the Trip and its Day ids in position order.
  async function tripWithDays(count: number) {
    const { trip } = await createTrip("Kyoto");
    for (let i = 1; i < count; i++) await post(`/api/trips/${trip.id}/days`, { position: i + 1 });
    const rows = await current().db.select().from(days).where(eq(days.tripId, trip.id)).orderBy(days.position);
    return { trip, ids: rows.map((r) => r.id) };
  }

  async function positionsOf(tripId: string) {
    const rows = await current().db.select().from(days).where(eq(days.tripId, tripId)).orderBy(days.position);
    return rows.map((r) => ({ id: r.id, position: r.position }));
  }

  return { post, createTrip, send, tripWithDays, positionsOf };
}
