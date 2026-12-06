import { eventSchema, tripSchema } from "@travel-planner/shared";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { places as placesTable } from "../db/schema";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestApp } from "../../test/test-app";
import { requestsTo } from "../../test/requests";
import { PlaceProviderError } from "./places";

let app: Awaited<ReturnType<typeof startTestApp>>;

beforeAll(async () => {
  app = await startTestApp();
});

beforeEach(async () => {
  await app.reset();
});

afterAll(() => app.stop());

const { post, createTrip } = requestsTo(() => app);

describe("places", () => {
  async function dayOf(tripId: string) {
    const trips = z.array(tripSchema).parse(await (await fetch(`${app.baseUrl}/api/trips`)).json());
    return trips.find((t) => t.id === tripId)!.days[0]!.id;
  }

  it("searches places and looks them up by id", async () => {
    const res = await fetch(`${app.baseUrl}/api/places/search?q=nara`);
    const { places } = (await res.json()) as { places: { id: string; name: string }[] };
    expect(places.map((p) => p.name)).toContain("Nara Park");
    const ids = places.map((p) => p.id).slice(0, 2).join(",");
    const looked = (await (await fetch(`${app.baseUrl}/api/places?ids=${encodeURIComponent(ids)}`)).json()) as { places: unknown[] };
    expect(looked.places).toHaveLength(2);
  });

  it("answers in the asked language, English without one, and rejects other languages", async () => {
    const nameFrom = async (path: string) => ((await (await fetch(`${app.baseUrl}${path}`)).json()) as { places: { name: string }[] }).places[0]!.name;
    expect(await nameFrom("/api/places/search?q=kinkaku&lang=zh")).toBe("金閣寺");
    expect(await nameFrom("/api/places?ids=fake:kinkaku-ji&lang=zh")).toBe("金閣寺");
    expect(await nameFrom("/api/places?ids=fake:kinkaku-ji")).toBe("Kinkaku-ji");
    expect((await fetch(`${app.baseUrl}/api/places?ids=fake:kinkaku-ji&lang=fr`)).status).toBe(400);
  });

  it("caches a new sample Trip's places in the language it was opened in", async () => {
    expect((await post("/api/sample-trip?lang=zh", {})).status).toBeLessThan(300);
    const rows = await app.db.select().from(placesTable).where(eq(placesTable.id, "fake:kinkaku-ji"));
    expect(rows.map((r) => r.language)).toContain("zh");
  });

  it("rejects an empty search and too many ids", async () => {
    expect((await fetch(`${app.baseUrl}/api/places/search?q=%20`)).status).toBe(400);
    expect((await fetch(`${app.baseUrl}/api/places?ids=${Array.from({ length: 21 }, (_, i) => `p${i}`).join(",")}`)).status).toBe(400);
  });

  it("keeps a place on an Event, changes it and clears it", async () => {
    const { trip } = await createTrip("Kyoto");
    const dayId = await dayOf(trip.id);
    const created = eventSchema.parse(
      await (await post(`/api/trips/${trip.id}/days/${dayId}/events`, { title: "Visit", placeId: "fake:nara-park" })).json(),
    );
    expect(created.placeId).toBe("fake:nara-park");
    expect(created.destinationId).toBeNull();

    const patch = (body: unknown) =>
      fetch(`${app.baseUrl}/api/trips/${trip.id}/events/${created.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const moved = eventSchema.parse(await (await patch({ placeId: "fake:todai-ji", destinationId: "fake:kyoto-station" })).json());
    expect([moved.placeId, moved.destinationId]).toEqual(["fake:todai-ji", "fake:kyoto-station"]);
    const cleared = eventSchema.parse(await (await patch({ placeId: null, destinationId: null })).json());
    expect([cleared.placeId, cleared.destinationId]).toEqual([null, null]);
  });

  it("refuses a place the provider does not know", async () => {
    const { trip } = await createTrip("Kyoto");
    const dayId = await dayOf(trip.id);
    const res = await post(`/api/trips/${trip.id}/days/${dayId}/events`, { title: "Visit", placeId: "fake:nowhere" });
    expect(res.status).toBe(400);
    const held = await post(`/api/trips/${trip.id}/backlog/events`, { title: "Visit", destinationId: "fake:nowhere" });
    expect(held.status).toBe(400);
  });

  it("refuses an unknown place on an update, and accepts the same place twice", async () => {
    const { trip } = await createTrip("Kyoto");
    const dayId = await dayOf(trip.id);
    const created = eventSchema.parse(await (await post(`/api/trips/${trip.id}/days/${dayId}/events`, { title: "Ferry", kind: "transport" })).json());
    const patch = (body: unknown) =>
      fetch(`${app.baseUrl}/api/trips/${trip.id}/events/${created.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    expect((await patch({ placeId: "fake:nowhere" })).status).toBe(400);
    expect((await patch({ destinationId: "fake:nowhere" })).status).toBe(400);
    expect((await patch({ placeId: "fake:nara-park", destinationId: "fake:nara-park" })).status).toBe(200);
  });

  it("answers 404 for a Trip that does not exist before looking up any place", async () => {
    const res = await post(`/api/trips/00000000-0000-4000-8000-000000000999/backlog/events`, { title: "x", placeId: "fake:nara-park" });
    expect(res.status).toBe(404);
  });

  it("brings the place back when a deleted Event is restored", async () => {
    const { trip } = await createTrip("Kyoto");
    const dayId = await dayOf(trip.id);
    const created = eventSchema.parse(
      await (await post(`/api/trips/${trip.id}/days/${dayId}/events`, { title: "Visit", placeId: "fake:nara-park" })).json(),
    );
    const deleted = await (await fetch(`${app.baseUrl}/api/trips/${trip.id}/events/${created.id}`, { method: "DELETE" })).json();
    const restored = eventSchema.parse(await (await post(`/api/trips/${trip.id}/events/restore`, deleted)).json());
    expect(restored.placeId).toBe("fake:nara-park");
  });
});

describe("places when the provider fails", () => {
  it("answers 502 for a search and for saving a place, not 500", async () => {
    const failing = await startTestApp({
      name: "failing",
      search: () => Promise.reject(new PlaceProviderError("Place search failed (503)")),
      findId: () => Promise.reject(new PlaceProviderError("Place search failed (503)")),
      get: () => Promise.reject(new PlaceProviderError("Place lookup failed (503)")),
      getOpeningHours: () => Promise.reject(new PlaceProviderError("Place opening hours failed (503)")),
      getPhoto: () => Promise.reject(new PlaceProviderError("Place photo failed (503)")),
      getPhotoUri: () => Promise.reject(new PlaceProviderError("Place photo failed (503)")),
    });
    try {
      await failing.reset();
      expect((await fetch(`${failing.baseUrl}/api/places/search?q=x`)).status).toBe(502);
      expect((await fetch(`${failing.baseUrl}/api/places?ids=a`)).status).toBe(502);
      const trip = tripSchema.parse(
        await (await fetch(`${failing.baseUrl}/api/trips`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "T" }) })).json(),
      );
      const res = await fetch(`${failing.baseUrl}/api/trips/${trip.id}/backlog/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "x", placeId: "p" }),
      });
      expect(res.status).toBe(502);
    } finally {
      await failing.stop();
    }
  });
});
