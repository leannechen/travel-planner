import { tripSchema } from "@travel-planner/shared";
import { z } from "zod";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestApp } from "../../test/test-app";
import { requestsTo } from "../../test/requests";

let app: Awaited<ReturnType<typeof startTestApp>>;

beforeAll(async () => {
  app = await startTestApp();
});

beforeEach(async () => {
  await app.reset();
});

afterAll(() => app.stop());

const { post, createTrip } = requestsTo(() => app);

describe("trips", () => {
  it("creates a Trip that starts with Day 1 and no Events", async () => {
    const { res, trip } = await createTrip("Kyoto");

    expect(res.status).toBe(201);
    expect(trip.title).toBe("Kyoto");
    expect(trip.days).toHaveLength(1);
    expect(trip.days[0]).toMatchObject({ position: 1, events: [] });
  });

  it("creates a Trip with the asked number of Days, and rejects a number outside 1 to 100", async () => {
    const res = await post("/api/trips", { title: "Kyoto", days: 3 });
    expect(res.status).toBe(201);
    const trip = tripSchema.parse(await res.json());
    expect(trip.days.map((d) => d.position)).toEqual([1, 2, 3]);
    const longest = tripSchema.parse(await (await post("/api/trips", { title: "Round the world", days: 100 })).json());
    expect(longest.days).toHaveLength(100);
    for (const days of [0, 101, 1.5]) expect((await post("/api/trips", { title: "Kyoto", days })).status).toBe(400);
  });

  it("rejects a blank title", async () => {
    const res = await post("/api/trips", { title: "   " });
    expect(res.status).toBe(400);
  });

  it("lists the Trips with their Events", async () => {
    const { trip } = await createTrip("Kyoto");
    const dayId = trip.days[0]!.id;
    await post(`/api/trips/${trip.id}/days/${dayId}/events`, { title: "Fushimi Inari" });

    const res = await fetch(`${app.baseUrl}/api/trips`);
    const trips = z.array(tripSchema).parse(await res.json());

    expect(trips).toHaveLength(1);
    expect(trips[0]!.days[0]!.events.map((e) => e.title)).toEqual(["Fushimi Inari"]);
  });
});

describe("Trip start date", () => {
  const list = async () => z.array(tripSchema).parse(await (await fetch(`${app.baseUrl}/api/trips`)).json());
  const patchTrip = (id: string, body: unknown) =>
    fetch(`${app.baseUrl}/api/trips/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("has none unless given at creation", async () => {
    expect((await createTrip("Plain")).trip.startDate).toBeNull();
    const dated = tripSchema.parse(await (await post("/api/trips", { title: "Dated", startDate: "2026-11-03" })).json());
    expect(dated.startDate).toBe("2026-11-03");
    expect((await list()).find((t) => t.id === dated.id)?.startDate).toBe("2026-11-03");
  });

  it("is set, changed and cleared", async () => {
    const { trip } = await createTrip("Kyoto");
    expect(await (await patchTrip(trip.id, { startDate: "2026-11-03" })).json()).toEqual({ title: "Kyoto", startDate: "2026-11-03", travelMode: "transit" });
    expect((await list()).find((t) => t.id === trip.id)?.startDate).toBe("2026-11-03");
    await patchTrip(trip.id, { startDate: "2026-12-01" });
    expect((await list()).find((t) => t.id === trip.id)?.startDate).toBe("2026-12-01");
    expect(await (await patchTrip(trip.id, { startDate: null })).json()).toEqual({ title: "Kyoto", startDate: null, travelMode: "transit" });
    expect((await list()).find((t) => t.id === trip.id)?.startDate).toBeNull();
  });

  it("refuses a date that does not exist or is not a date, at creation and later", async () => {
    const { trip } = await createTrip("Kyoto");
    for (const startDate of ["2026-02-30", "soon", "", 5]) {
      expect((await patchTrip(trip.id, { startDate })).status, String(startDate)).toBe(400);
    }
    expect((await patchTrip(trip.id, {})).status).toBe(400);
    expect((await post("/api/trips", { title: "x", startDate: "2026-02-30" })).status).toBe(400);
  });

  it("answers 404 for a Trip that is not there", async () => {
    expect((await patchTrip("00000000-0000-4000-8000-000000000000", { startDate: null })).status).toBe(404);
  });
});
