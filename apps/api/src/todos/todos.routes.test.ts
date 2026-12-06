import { deletedEventSchema, eventSchema, tripSchema } from "@travel-planner/shared";
import { z } from "zod";
import { trips, users, events } from "../db/schema";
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

const { post, send, createTrip, tripWithDays } = requestsTo(() => app);

describe("Todos", () => {
  // The user the test app acts as, known once a request has created it.
  let ME = "";
  beforeEach(async () => {
    ME = ((await (await fetch(`${app.baseUrl}/api/me`)).json()) as { id: string }).id;
  });

  async function listedTrip(tripId: string) {
    const all = z.array(tripSchema).parse(await (await fetch(`${app.baseUrl}/api/trips`)).json());
    return all.find((t) => t.id === tripId)!;
  }

  async function addTodo(tripId: string, text: string, eventId: string | null = null) {
    const res = await post(`/api/trips/${tripId}/todos`, { text, eventId });
    return { res, body: (await res.json()) as Record<string, unknown> };
  }

  async function eventOn(tripId: string, dayId: string, title = "Kiyomizu-dera") {
    return eventSchema.parse(await (await post(`/api/trips/${tripId}/days/${dayId}/events`, { title })).json());
  }

  it("tells who the current user is", async () => {
    const res = await fetch(`${app.baseUrl}/api/me`);
    expect(await res.json()).toEqual({ id: ME, guest: false });
  });

  it("starts a Trip with no Todos", async () => {
    const { trip } = await createTrip("Kyoto");
    expect(trip.todos).toEqual([]);
  });

  it("adds a Trip Todo and an Event Todo, listed with the Trip", async () => {
    const { trip } = await createTrip("Kyoto");
    const event = await eventOn(trip.id, trip.days[0]!.id);

    const a = await addTodo(trip.id, "  Book Shinkansen seats ");
    const b = await addTodo(trip.id, "Bring coins", event.id);

    expect(a.res.status).toBe(201);
    expect(a.body).toMatchObject({ text: "Book Shinkansen seats", eventId: null, done: false, createdBy: ME });
    expect(b.body).toMatchObject({ eventId: event.id });
    expect((await listedTrip(trip.id)).todos.map((t) => t.text)).toEqual(["Book Shinkansen seats", "Bring coins"]);
  });

  it("rejects blank text", async () => {
    const { trip } = await createTrip("Kyoto");
    expect((await addTodo(trip.id, "   ")).res.status).toBe(400);
  });

  it("refuses a Todo for an Event of another Trip", async () => {
    const { trip } = await createTrip("Kyoto");
    const { trip: other } = await createTrip("Osaka");
    const foreign = await eventOn(other.id, other.days[0]!.id);
    expect((await addTodo(trip.id, "Nope", foreign.id)).res.status).toBe(404);
  });

  it("refuses a Todo for an archived Event", async () => {
    const { trip } = await createTrip("Kyoto");
    const event = await eventOn(trip.id, trip.days[0]!.id);
    await send("PATCH", `/api/trips/${trip.id}/events/${event.id}`, { area: "archive" });
    expect((await addTodo(trip.id, "Too late", event.id)).res.status).toBe(409);
  });

  it("returns 404 for someone else's Trip", async () => {
    const [other] = await app.db.insert(users).values({}).returning();
    const [theirs] = await app.db.insert(trips).values({ ownerId: other!.id, title: "Theirs" }).returning();
    expect((await addTodo(theirs!.id, "Mine now")).res.status).toBe(404);
  });

  it("does not touch a Todo through another Trip", async () => {
    const { trip } = await createTrip("Kyoto");
    const { trip: other } = await createTrip("Osaka");
    const { body } = await addTodo(trip.id, "Mine");
    const path = `/api/trips/${other.id}/todos/${body.id}`;
    expect((await send("PATCH", path, { done: true })).status).toBe(404);
    expect((await send("DELETE", path)).status).toBe(404);
    expect((await listedTrip(trip.id)).todos).toHaveLength(1);
  });

  it("ticks, renames and deletes a Todo", async () => {
    const { trip } = await createTrip("Kyoto");
    const { body } = await addTodo(trip.id, "Buy ICOCA");
    const path = `/api/trips/${trip.id}/todos/${body.id}`;

    const done = await send("PATCH", path, { done: true });
    expect(await done.json()).toMatchObject({ done: true, text: "Buy ICOCA" });
    const renamed = await send("PATCH", path, { text: "Buy two ICOCA" });
    expect(await renamed.json()).toMatchObject({ done: true, text: "Buy two ICOCA" });
    expect((await send("PATCH", path, {})).status).toBe(400);

    expect((await send("DELETE", path)).status).toBe(204);
    expect((await listedTrip(trip.id)).todos).toEqual([]);
    expect((await send("DELETE", path)).status).toBe(404);
    expect((await send("PATCH", path, { done: false })).status).toBe(404);
  });

  describe("archiving an Event", () => {
    it("deletes that Event's Todos and keeps the others", async () => {
      const { trip } = await createTrip("Kyoto");
      const dayId = trip.days[0]!.id;
      const kiyomizu = await eventOn(trip.id, dayId);
      const gion = await eventOn(trip.id, dayId, "Gion");
      await addTodo(trip.id, "Trip level");
      await addTodo(trip.id, "Gion todo", gion.id);
      await addTodo(trip.id, "Kiyomizu todo", kiyomizu.id);

      await send("PATCH", `/api/trips/${trip.id}/events/${kiyomizu.id}`, { area: "archive" });

      expect((await listedTrip(trip.id)).todos.map((t) => t.text)).toEqual(["Trip level", "Gion todo"]);
    });

    it("does not bring the Todos back when the Event is taken back", async () => {
      const { trip } = await createTrip("Kyoto");
      const event = await eventOn(trip.id, trip.days[0]!.id);
      await addTodo(trip.id, "Book", event.id);
      await send("PATCH", `/api/trips/${trip.id}/events/${event.id}`, { area: "archive" });
      await send("PATCH", `/api/trips/${trip.id}/events/${event.id}`, { area: "backlog" });
      expect((await listedTrip(trip.id)).todos).toEqual([]);
    });

    it("keeps the Todos when the Event goes to the Backlog or is edited in the Archive", async () => {
      const { trip } = await createTrip("Kyoto");
      const event = await eventOn(trip.id, trip.days[0]!.id);
      await addTodo(trip.id, "Book", event.id);
      await send("PATCH", `/api/trips/${trip.id}/events/${event.id}`, { area: "backlog" });
      await send("PATCH", `/api/trips/${trip.id}/events/${event.id}`, { title: "Renamed" });
      expect((await listedTrip(trip.id)).todos).toHaveLength(1);
    });
  });

  it("keeps an Event's Todos when its Day is deleted and the Event moves to the Backlog", async () => {
    const { trip, ids } = await tripWithDays(2);
    const event = await eventOn(trip.id, ids[1]!);
    await addTodo(trip.id, "Book", event.id);

    await send("DELETE", `/api/trips/${trip.id}/days/${ids[1]}`);

    const listed = await listedTrip(trip.id);
    expect(listed.backlog.map((e) => e.id)).toEqual([event.id]);
    expect(listed.todos.map((t) => t.text)).toEqual(["Book"]);
  });

  describe("deleting an Event", () => {
    it("removes it and its Todos and returns both as they were", async () => {
      const { trip } = await createTrip("Kyoto");
      const event = await eventOn(trip.id, trip.days[0]!.id);
      await addTodo(trip.id, "Trip level");
      await addTodo(trip.id, "Book", event.id);

      const res = await send("DELETE", `/api/trips/${trip.id}/events/${event.id}`);
      const deleted = deletedEventSchema.parse(await res.json());

      expect(res.status).toBe(200);
      expect(deleted.event).toEqual(event);
      expect(deleted.todos.map((t) => t.text)).toEqual(["Book"]);
      const listed = await listedTrip(trip.id);
      expect(listed.days[0]!.events).toEqual([]);
      expect(listed.todos.map((t) => t.text)).toEqual(["Trip level"]);
    });

    it("deletes an Event in the Backlog or the Archive", async () => {
      const { trip } = await createTrip("Kyoto");
      const event = await eventOn(trip.id, trip.days[0]!.id);
      await send("PATCH", `/api/trips/${trip.id}/events/${event.id}`, { area: "archive" });
      expect((await send("DELETE", `/api/trips/${trip.id}/events/${event.id}`)).status).toBe(200);
      expect((await listedTrip(trip.id)).archive).toEqual([]);
    });

    it("returns 404 for an unknown Event or someone else's Trip", async () => {
      const { trip } = await createTrip("Kyoto");
      expect((await send("DELETE", `/api/trips/${trip.id}/events/22222222-2222-4222-8222-222222222222`)).status).toBe(404);
      const [other] = await app.db.insert(users).values({}).returning();
      const [theirs] = await app.db.insert(trips).values({ ownerId: other!.id, title: "Theirs" }).returning();
      const [theirEvent] = await app.db.insert(events).values({ tripId: theirs!.id, holding: "backlog", title: "X" }).returning();
      expect((await send("DELETE", `/api/trips/${theirs!.id}/events/${theirEvent!.id}`)).status).toBe(404);
    });
  });

  describe("restoring a deleted Event (undo)", () => {
    const restore = (tripId: string, body: unknown) => post(`/api/trips/${tripId}/events/restore`, body);

    async function deleted(tripId: string, eventId: string) {
      return deletedEventSchema.parse(await (await send("DELETE", `/api/trips/${tripId}/events/${eventId}`)).json());
    }

    it("puts the Event back with the same id, place and Todos", async () => {
      const { trip } = await createTrip("Kyoto");
      const event = await eventOn(trip.id, trip.days[0]!.id);
      await addTodo(trip.id, "Book", event.id);
      const snapshot = await deleted(trip.id, event.id);

      const res = await restore(trip.id, snapshot);

      expect(res.status).toBe(201);
      const listed = await listedTrip(trip.id);
      expect(listed.days[0]!.events).toEqual([event]);
      expect(listed.todos).toEqual(snapshot.todos);
    });

    it("puts a Backlog Event back in the Backlog", async () => {
      const { trip } = await createTrip("Kyoto");
      const event = await eventOn(trip.id, trip.days[0]!.id);
      await send("PATCH", `/api/trips/${trip.id}/events/${event.id}`, { area: "backlog" });
      const snapshot = await deleted(trip.id, event.id);
      await restore(trip.id, snapshot);
      expect((await listedTrip(trip.id)).backlog.map((e) => e.id)).toEqual([event.id]);
    });

    it("puts the Event in the Backlog when its Day is gone", async () => {
      const { trip, ids } = await tripWithDays(2);
      const event = await eventOn(trip.id, ids[1]!);
      await addTodo(trip.id, "Book", event.id);
      const snapshot = await deleted(trip.id, event.id);
      await send("DELETE", `/api/trips/${trip.id}/days/${ids[1]}`);

      const res = await restore(trip.id, snapshot);

      expect(res.status).toBe(201);
      const listed = await listedTrip(trip.id);
      expect(listed.backlog.map((e) => e.id)).toEqual([event.id]);
      expect(listed.todos).toHaveLength(1);
    });

    it("puts a stay in the Backlog when its nights no longer fit", async () => {
      const { trip, ids } = await tripWithDays(2);
      const stay = eventSchema.parse(
        await (await post(`/api/trips/${trip.id}/days/${ids[0]}/events`, { title: "Hotel", kind: "lodging", nights: 2 })).json(),
      );
      const snapshot = await deleted(trip.id, stay.id);
      await send("DELETE", `/api/trips/${trip.id}/days/${ids[1]}`);

      await restore(trip.id, snapshot);

      expect((await listedTrip(trip.id)).backlog.map((e) => e.id)).toEqual([stay.id]);
    });

    it("refuses an Event that already exists", async () => {
      const { trip } = await createTrip("Kyoto");
      const event = await eventOn(trip.id, trip.days[0]!.id);
      const res = await restore(trip.id, { event, todos: [] });
      expect(res.status).toBe(409);
    });

    it("refuses Todos for an archived Event", async () => {
      const { trip } = await createTrip("Kyoto");
      const event = await eventOn(trip.id, trip.days[0]!.id);
      const snapshot = await deleted(trip.id, event.id);
      const todo = { id: "33333333-3333-4333-8333-333333333333", eventId: event.id, text: "x", done: false, createdBy: ME };
      const res = await restore(trip.id, { event: { ...snapshot.event, dayId: null, holding: "archive" }, todos: [todo] });
      expect(res.status).toBe(400);
    });

    it("keeps the order of several Todos", async () => {
      const { trip } = await createTrip("Kyoto");
      const event = await eventOn(trip.id, trip.days[0]!.id);
      for (const text of ["one", "two", "three"]) await addTodo(trip.id, text, event.id);
      const snapshot = await deleted(trip.id, event.id);
      await restore(trip.id, snapshot);
      expect((await listedTrip(trip.id)).todos.map((t) => t.text)).toEqual(["one", "two", "three"]);
    });

    it("refuses Todos that belong to another Event", async () => {
      const { trip } = await createTrip("Kyoto");
      const event = await eventOn(trip.id, trip.days[0]!.id);
      const snapshot = await deleted(trip.id, event.id);
      const stray = { id: "33333333-3333-4333-8333-333333333333", eventId: "44444444-4444-4444-8444-444444444444", text: "x", done: false, createdBy: ME };
      expect((await restore(trip.id, { ...snapshot, todos: [stray] })).status).toBe(400);
      expect((await listedTrip(trip.id)).days[0]!.events).toEqual([]);
    });

    it("returns 404 for someone else's Trip", async () => {
      const { trip } = await createTrip("Kyoto");
      const event = await eventOn(trip.id, trip.days[0]!.id);
      const snapshot = await deleted(trip.id, event.id);
      const [other] = await app.db.insert(users).values({}).returning();
      const [theirs] = await app.db.insert(trips).values({ ownerId: other!.id, title: "Theirs" }).returning();
      expect((await restore(theirs!.id, snapshot)).status).toBe(404);
    });
  });
});
