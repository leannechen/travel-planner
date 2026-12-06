import { daySchema, dayDeletionSchema, eventSchema, tripSchema } from "@travel-planner/shared";
import { z } from "zod";
import { trips, users, days } from "../db/schema";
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

const { post, send, createTrip, tripWithDays, positionsOf } = requestsTo(() => app);

const daysSchema = z.array(daySchema);

describe("inserting a Day", () => {
  it("inserts in the middle and renumbers later Days", async () => {
    const { trip, ids } = await tripWithDays(3);

    const res = await post(`/api/trips/${trip.id}/days`, { position: 2 });
    const result = daysSchema.parse(await res.json());

    expect(res.status).toBe(201);
    expect(result.map((d) => d.position)).toEqual([1, 2, 3, 4]);
    expect(result[0]!.id).toBe(ids[0]);
    expect(result[2]!.id).toBe(ids[1]);
    expect(result[3]!.id).toBe(ids[2]);
    expect(result[1]!.events).toEqual([]);
  });

  it("appends at position N+1", async () => {
    const { trip } = await tripWithDays(2);
    const res = await post(`/api/trips/${trip.id}/days`, { position: 3 });
    expect(daysSchema.parse(await res.json()).map((d) => d.position)).toEqual([1, 2, 3]);
  });

  it("rejects a position past N+1 and a non-positive position", async () => {
    const { trip } = await tripWithDays(2);
    expect((await post(`/api/trips/${trip.id}/days`, { position: 4 })).status).toBe(400);
    expect((await post(`/api/trips/${trip.id}/days`, { position: 0 })).status).toBe(400);
    expect(await positionsOf(trip.id)).toHaveLength(2);
  });

  it("returns 404 for an unknown Trip", async () => {
    const res = await post("/api/trips/11111111-1111-4111-8111-111111111111/days", { position: 1 });
    expect(res.status).toBe(404);
  });

  it("keeps Events with their Day", async () => {
    const { trip, ids } = await tripWithDays(2);
    await post(`/api/trips/${trip.id}/days/${ids[1]}/events`, { title: "Kinkaku-ji" });

    const result = daysSchema.parse(await (await post(`/api/trips/${trip.id}/days`, { position: 1 })).json());

    expect(result.map((d) => d.events.map((e) => e.title))).toEqual([[], [], ["Kinkaku-ji"]]);
  });
});

describe("reordering Days", () => {
  it("applies the new order and numbers Days by position", async () => {
    const { trip, ids } = await tripWithDays(3);
    const order = [ids[2]!, ids[0]!, ids[1]!];

    const res = await send("PUT", `/api/trips/${trip.id}/days/order`, { dayIds: order });
    const result = daysSchema.parse(await res.json());

    expect(res.status).toBe(200);
    expect(result.map((d) => d.id)).toEqual(order);
    expect(result.map((d) => d.position)).toEqual([1, 2, 3]);
    expect(await positionsOf(trip.id)).toEqual(order.map((id, i) => ({ id, position: i + 1 })));
  });

  it("moves Events with their Day", async () => {
    const { trip, ids } = await tripWithDays(2);
    await post(`/api/trips/${trip.id}/days/${ids[0]}/events`, { title: "Nishiki Market" });

    const res = await send("PUT", `/api/trips/${trip.id}/days/order`, { dayIds: [ids[1], ids[0]] });
    const result = daysSchema.parse(await res.json());

    expect(result[1]!.events.map((e) => e.title)).toEqual(["Nishiki Market"]);
  });

  it("rejects a list that misses, repeats or adds a Day and changes nothing", async () => {
    const { trip, ids } = await tripWithDays(2);
    const path = `/api/trips/${trip.id}/days/order`;
    const stranger = "11111111-1111-4111-8111-111111111111";

    expect((await send("PUT", path, { dayIds: [ids[0]] })).status).toBe(400);
    expect((await send("PUT", path, { dayIds: [ids[0], ids[0]] })).status).toBe(400);
    expect((await send("PUT", path, { dayIds: [ids[0], ids[1], stranger] })).status).toBe(400);
    expect((await send("PUT", path, { dayIds: "nope" })).status).toBe(400);
    expect((await positionsOf(trip.id)).map((d) => d.id)).toEqual(ids);
  });

  it("returns 404 for someone else's Trip", async () => {
    const [other] = await app.db.insert(users).values({}).returning();
    const [theirTrip] = await app.db.insert(trips).values({ ownerId: other!.id, title: "Theirs" }).returning();
    const [theirDay] = await app.db.insert(days).values({ tripId: theirTrip!.id, position: 1 }).returning();

    const res = await send("PUT", `/api/trips/${theirTrip!.id}/days/order`, { dayIds: [theirDay!.id] });

    expect(res.status).toBe(404);
  });

  it("survives concurrent reorders with valid, unique positions", async () => {
    const { trip, ids } = await tripWithDays(4);
    const path = `/api/trips/${trip.id}/days/order`;

    const responses = await Promise.all([
      send("PUT", path, { dayIds: [...ids].reverse() }),
      send("PUT", path, { dayIds: [ids[1], ids[2], ids[3], ids[0]] }),
      send("PUT", path, { dayIds: [ids[3], ids[0], ids[1], ids[2]] }),
    ]);

    expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
    const final = await positionsOf(trip.id);
    expect(final.map((d) => d.position)).toEqual([1, 2, 3, 4]);
    // The result is one of the submitted orders as a whole, not a mix of them.
    const submitted = [
      [...ids].reverse(),
      [ids[1], ids[2], ids[3], ids[0]],
      [ids[3], ids[0], ids[1], ids[2]],
    ];
    expect(submitted).toContainEqual(final.map((d) => d.id));
  });

  it("keeps positions 1..N when Days are inserted and deleted at the same time", async () => {
    const { trip, ids } = await tripWithDays(4);

    const responses = await Promise.all([
      post(`/api/trips/${trip.id}/days`, { position: 1 }),
      send("DELETE", `/api/trips/${trip.id}/days/${ids[1]}`),
      send("DELETE", `/api/trips/${trip.id}/days/${ids[2]}`),
    ]);

    expect(responses.map((r) => r.status)).toEqual([201, 200, 200]);
    const final = await positionsOf(trip.id);
    expect(final.map((d) => d.position)).toEqual([1, 2, 3]);
    expect(final.map((d) => d.id)).toContain(ids[0]);
    expect(final.map((d) => d.id)).toContain(ids[3]);
  });
});

describe("deleting a Day", () => {
  it("deletes an empty Day and renumbers the rest", async () => {
    const { trip, ids } = await tripWithDays(3);

    const res = await send("DELETE", `/api/trips/${trip.id}/days/${ids[1]}`);
    const result = dayDeletionSchema.parse(await res.json());

    expect(res.status).toBe(200);
    expect(result.days.map((d) => d.id)).toEqual([ids[0], ids[2]]);
    expect(result.days.map((d) => d.position)).toEqual([1, 2]);
    expect(result.backlog).toEqual([]);
  });

  it("moves the Events of a deleted Day to the Backlog, keeping their details", async () => {
    const { trip, ids } = await tripWithDays(2);
    await post(`/api/trips/${trip.id}/days/${ids[0]}/events`, { title: "Gion", startMinute: 600, durationMinutes: 90 });
    await post(`/api/trips/${trip.id}/days/${ids[0]}/events`, { title: "Tea", kind: "meal" });

    const res = await send("DELETE", `/api/trips/${trip.id}/days/${ids[0]}`);
    const result = dayDeletionSchema.parse(await res.json());

    expect(res.status).toBe(200);
    expect(result.days.map((d) => d.id)).toEqual([ids[1]]);
    expect(result.backlog.map((e) => e.title)).toEqual(["Gion", "Tea"]);
    expect(result.backlog[0]).toMatchObject({ dayId: null, holding: "backlog", startMinute: 600, durationMinutes: 90 });
    expect(await positionsOf(trip.id)).toEqual([{ id: ids[1], position: 1 }]);
  });

  it("puts the moved Events after those already in the Backlog", async () => {
    const { trip, ids } = await tripWithDays(2);
    await post(`/api/trips/${trip.id}/backlog/events`, { title: "Idea" });
    await post(`/api/trips/${trip.id}/days/${ids[1]}/events`, { title: "Gion" });

    const result = dayDeletionSchema.parse(await (await send("DELETE", `/api/trips/${trip.id}/days/${ids[1]}`)).json());

    expect(result.backlog.map((e) => e.title)).toEqual(["Idea", "Gion"]);
  });

  it("refuses to delete the last Day", async () => {
    const { trip, ids } = await tripWithDays(1);
    const res = await send("DELETE", `/api/trips/${trip.id}/days/${ids[0]}`);
    expect(res.status).toBe(409);
  });

  it("returns 404 for a Day posted under another Trip", async () => {
    const { ids } = await tripWithDays(2);
    const { trip: other } = await createTrip("Osaka");

    const res = await send("DELETE", `/api/trips/${other.id}/days/${ids[0]}`);

    expect(res.status).toBe(404);
  });
});

describe("restoring a deleted Day (undo)", () => {
  const restore = (tripId: string, body: unknown) => post(`/api/trips/${tripId}/days/restore`, body);

  async function deleteDay(tripId: string, dayId: string) {
    return dayDeletionSchema.parse(await (await send("DELETE", `/api/trips/${tripId}/days/${dayId}`)).json());
  }

  it("puts the Day back at its position with its Events", async () => {
    const { trip, ids } = await tripWithDays(3);
    const gion = eventSchema.parse(await (await post(`/api/trips/${trip.id}/days/${ids[1]}/events`, { title: "Gion", startMinute: 600 })).json());
    await deleteDay(trip.id, ids[1]!);

    const res = await restore(trip.id, {
      dayId: ids[1],
      position: 2,
      placements: [{ eventId: gion.id, dayId: ids[1], nights: null }],
    });
    const result = dayDeletionSchema.parse(await res.json());

    expect(res.status).toBe(201);
    expect(result.days.map((d) => d.id)).toEqual(ids);
    expect(result.days.map((d) => d.position)).toEqual([1, 2, 3]);
    expect(result.days[1]!.events).toMatchObject([{ id: gion.id, title: "Gion", startMinute: 600, holding: null }]);
    expect(result.backlog).toEqual([]);
  });

  it("gives a stay its nights and check-in Day back", async () => {
    const { trip, ids } = await tripWithDays(5);
    const stay = eventSchema.parse(
      await (await post(`/api/trips/${trip.id}/days/${ids[1]}/events`, { title: "Hotel", kind: "lodging", nights: 3 })).json(),
    );
    await deleteDay(trip.id, ids[1]!); // check-in Day goes: the stay moves to Day 3 with 2 nights

    const result = dayDeletionSchema.parse(
      await (await restore(trip.id, { dayId: ids[1], position: 2, placements: [{ eventId: stay.id, dayId: ids[1], nights: 3 }] })).json(),
    );

    expect(result.days[1]!.events).toMatchObject([{ id: stay.id, nights: 3 }]);
    expect(result.days[2]!.events).toEqual([]);
  });

  it("brings back a stay that had gone to the Backlog", async () => {
    const { trip, ids } = await tripWithDays(3);
    const stay = eventSchema.parse(
      await (await post(`/api/trips/${trip.id}/days/${ids[1]}/events`, { title: "Hotel", kind: "lodging", nights: 1 })).json(),
    );
    await deleteDay(trip.id, ids[1]!);
    const result = dayDeletionSchema.parse(
      await (await restore(trip.id, { dayId: ids[1], position: 2, placements: [{ eventId: stay.id, dayId: ids[1], nights: 1 }] })).json(),
    );
    expect(result.backlog).toEqual([]);
    expect(result.days[1]!.events.map((e) => e.id)).toEqual([stay.id]);
  });

  it("refuses a Day id that exists, a bad position, a Day that is not restored, or an Event of another Trip", async () => {
    const { trip, ids } = await tripWithDays(2);
    const { trip: other } = await createTrip("Other");
    const foreign = eventSchema.parse(await (await post(`/api/trips/${other.id}/backlog/events`, { title: "Theirs" })).json());
    const fresh = "22222222-2222-4222-8222-222222222222";

    expect((await restore(trip.id, { dayId: ids[0], position: 1, placements: [] })).status).toBe(409);
    expect((await restore(trip.id, { dayId: fresh, position: 4, placements: [] })).status).toBe(400);
    expect((await restore(trip.id, { dayId: fresh, position: 1, placements: [{ eventId: foreign.id, dayId: fresh, nights: null }] })).status).toBe(400);
    expect((await restore(trip.id, { dayId: fresh, position: 1, placements: [{ eventId: foreign.id, dayId: ids[0], nights: null }] })).status).toBe(400);
    expect(await positionsOf(trip.id)).toHaveLength(2);
  });

  it("does not bring back an Event that was archived since the deletion", async () => {
    const { trip, ids } = await tripWithDays(2);
    const gion = eventSchema.parse(await (await post(`/api/trips/${trip.id}/days/${ids[1]}/events`, { title: "Gion" })).json());
    await deleteDay(trip.id, ids[1]!);
    await send("PATCH", `/api/trips/${trip.id}/events/${gion.id}`, { area: "archive" });

    const res = await restore(trip.id, { dayId: ids[1], position: 2, placements: [{ eventId: gion.id, dayId: ids[1], nights: null }] });
    const result = dayDeletionSchema.parse(await res.json());

    expect(res.status).toBe(201);
    expect(result.days[1]!.events).toEqual([]);
    const [listed] = z.array(tripSchema).parse(await (await fetch(`${app.baseUrl}/api/trips`)).json()).filter((t) => t.id === trip.id);
    expect(listed!.archive.map((e) => e.id)).toEqual([gion.id]);
  });

  it("refuses to put a stay back where its nights no longer fit", async () => {
    const { trip, ids } = await tripWithDays(3);
    const stay = eventSchema.parse(
      await (await post(`/api/trips/${trip.id}/days/${ids[0]}/events`, { title: "Hotel", kind: "lodging", nights: 2 })).json(),
    );
    await deleteDay(trip.id, ids[1]!); // the stay now has 1 night
    await send("PUT", `/api/trips/${trip.id}/days/order`, { dayIds: [ids[2], ids[0]] });

    const res = await restore(trip.id, { dayId: ids[1], position: 2, placements: [{ eventId: stay.id, dayId: ids[0], nights: 2 }] });

    expect(res.status).toBe(400);
    expect(await positionsOf(trip.id)).toHaveLength(2);
  });

  it("returns 404 for someone else's Trip", async () => {
    const [other] = await app.db.insert(users).values({}).returning();
    const [theirs] = await app.db.insert(trips).values({ ownerId: other!.id, title: "Theirs" }).returning();
    const res = await restore(theirs!.id, { dayId: "22222222-2222-4222-8222-222222222222", position: 1, placements: [] });
    expect(res.status).toBe(404);
  });
});

describe("restoring a Day after one of its moved Events was deleted", () => {
  it("restores the Day and the remaining Events", async () => {
    const { trip, ids } = await tripWithDays(2);
    const mk = async (title: string) =>
      eventSchema.parse(await (await post(`/api/trips/${trip.id}/days/${ids[1]}/events`, { title })).json());
    const gion = await mk("Gion");
    const nara = await mk("Nara");
    await send("DELETE", `/api/trips/${trip.id}/days/${ids[1]}`);
    await send("DELETE", `/api/trips/${trip.id}/events/${gion.id}`);

    const res = await post(`/api/trips/${trip.id}/days/restore`, {
      dayId: ids[1],
      position: 2,
      placements: [gion, nara].map((e) => ({ eventId: e.id, dayId: ids[1], nights: null })),
    });

    expect(res.status).toBe(201);
    expect(dayDeletionSchema.parse(await res.json()).days[1]!.events.map((e) => e.id)).toEqual([nara.id]);
  });
});
