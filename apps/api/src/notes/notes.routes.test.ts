import { noteSchema, tripSchema } from "@travel-planner/shared";
import { z } from "zod";
import { trips, users } from "../db/schema";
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

const { post, send, createTrip } = requestsTo(() => app);

describe("Notes", () => {
  async function listedNotes(tripId: string) {
    const all = z.array(tripSchema).parse(await (await fetch(`${app.baseUrl}/api/trips`)).json());
    return all.find((t) => t.id === tripId)!.notes;
  }

  async function addNote(tripId: string, body: string) {
    const res = await post(`/api/trips/${tripId}/notes`, { body });
    return { res, json: (await res.json()) as unknown };
  }

  it("starts a Trip with no Notes", async () => {
    const { trip } = await createTrip("Kyoto");
    expect(trip.notes).toEqual([]);
  });

  it("adds a Note, unpinned, and lists it with the Trip", async () => {
    const { trip } = await createTrip("Kyoto");
    const { res, json } = await addNote(trip.id, "# Day 1–3 Kyoto\n- Day 4–5 Osaka");
    expect(res.status).toBe(201);
    expect(noteSchema.parse(json)).toMatchObject({ body: "# Day 1–3 Kyoto\n- Day 4–5 Osaka", pinned: false });
    expect(await listedNotes(trip.id)).toEqual([json]);
  });

  it("rejects an empty or too long Note", async () => {
    const { trip } = await createTrip("Kyoto");
    expect((await addNote(trip.id, "  \n ")).res.status).toBe(400);
    expect((await addNote(trip.id, "x".repeat(20001))).res.status).toBe(400);
  });

  it("lists the most recently edited Note first", async () => {
    const { trip } = await createTrip("Kyoto");
    const a = noteSchema.parse((await addNote(trip.id, "first")).json);
    const b = noteSchema.parse((await addNote(trip.id, "second")).json);
    expect((await listedNotes(trip.id)).map((n) => n.id)).toEqual([b.id, a.id]);

    await send("PATCH", `/api/trips/${trip.id}/notes/${a.id}`, { body: "first, edited" });

    expect((await listedNotes(trip.id)).map((n) => n.id)).toEqual([a.id, b.id]);
  });

  it("pins and unpins without counting as an edit", async () => {
    const { trip } = await createTrip("Kyoto");
    const a = noteSchema.parse((await addNote(trip.id, "first")).json);
    await addNote(trip.id, "second");

    const res = await send("PATCH", `/api/trips/${trip.id}/notes/${a.id}`, { pinned: true });
    const pinned = noteSchema.parse(await res.json());

    expect(pinned).toEqual({ ...a, pinned: true });
    expect((await send("PATCH", `/api/trips/${trip.id}/notes/${a.id}`, { pinned: false })).status).toBe(200);
  });

  it("refuses to empty a Note, and an empty change", async () => {
    const { trip } = await createTrip("Kyoto");
    const a = noteSchema.parse((await addNote(trip.id, "first")).json);
    const path = `/api/trips/${trip.id}/notes/${a.id}`;
    expect((await send("PATCH", path, { body: "  " })).status).toBe(400);
    expect((await send("PATCH", path, {})).status).toBe(400);
  });

  it("deletes a Note", async () => {
    const { trip } = await createTrip("Kyoto");
    const a = noteSchema.parse((await addNote(trip.id, "first")).json);
    const path = `/api/trips/${trip.id}/notes/${a.id}`;
    expect((await send("DELETE", path)).status).toBe(204);
    expect(await listedNotes(trip.id)).toEqual([]);
    expect((await send("DELETE", path)).status).toBe(404);
  });

  describe("restoring a deleted Note (undo)", () => {
    const restore = (tripId: string, note: unknown) => post(`/api/trips/${tripId}/notes/restore`, { note });

    it("puts the Note back with its id, pin and edit time, so its place in the list is kept", async () => {
      const { trip } = await createTrip("Kyoto");
      const a = noteSchema.parse((await addNote(trip.id, "first")).json);
      await addNote(trip.id, "second");
      const pinned = noteSchema.parse(await (await send("PATCH", `/api/trips/${trip.id}/notes/${a.id}`, { pinned: true })).json());
      await send("DELETE", `/api/trips/${trip.id}/notes/${a.id}`);

      const res = await restore(trip.id, pinned);

      expect(res.status).toBe(201);
      expect(noteSchema.parse(await res.json())).toEqual(pinned);
      expect((await listedNotes(trip.id)).map((n) => n.id)).toContain(a.id);
      expect((await listedNotes(trip.id)).find((n) => n.id === a.id)).toEqual(pinned);
    });

    it("refuses a Note that already exists, with an empty text, or in someone else's Trip", async () => {
      const { trip } = await createTrip("Kyoto");
      const a = noteSchema.parse((await addNote(trip.id, "first")).json);
      expect((await restore(trip.id, a)).status).toBe(409);
      expect((await restore(trip.id, { ...a, id: "55555555-5555-4555-8555-555555555555", body: " " })).status).toBe(400);
      const [other] = await app.db.insert(users).values({}).returning();
      const [theirs] = await app.db.insert(trips).values({ ownerId: other!.id, title: "Theirs" }).returning();
      expect((await restore(theirs!.id, { ...a, id: "55555555-5555-4555-8555-555555555555" })).status).toBe(404);
    });
  });

  it("does not reach a Note through another Trip", async () => {
    const { trip } = await createTrip("Kyoto");
    const { trip: other } = await createTrip("Osaka");
    const a = noteSchema.parse((await addNote(trip.id, "mine")).json);
    const path = `/api/trips/${other.id}/notes/${a.id}`;
    expect((await send("PATCH", path, { pinned: true })).status).toBe(404);
    expect((await send("DELETE", path)).status).toBe(404);
    expect(await listedNotes(trip.id)).toHaveLength(1);
  });

  it("returns 404 for someone else's Trip", async () => {
    const [other] = await app.db.insert(users).values({}).returning();
    const [theirs] = await app.db.insert(trips).values({ ownerId: other!.id, title: "Theirs" }).returning();
    expect((await addNote(theirs!.id, "Mine now")).res.status).toBe(404);
  });
});
