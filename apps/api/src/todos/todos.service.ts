import type { CreateTodoInput, Todo, UpdateTodoInput } from "@travel-planner/shared";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { events, todos, trips } from "../db/schema";
import { takeTripRoom } from "../quota/limits";
import { canEditTrip, editableBy } from "../trips/access";

export function toTodo(row: typeof todos.$inferSelect): Todo {
  return { id: row.id, eventId: row.eventId, text: row.text, done: row.done, createdBy: row.createdBy };
}

export const todoOrder = [asc(todos.createdAt), asc(todos.id)];

// Every Todo function returns undefined when the Trip is not owned by this user (or the Todo or
// Event is not in it).

// Adds a Trip Todo, or an Event Todo when `eventId` is set. An archived Event has no Todos
// (they are deleted on archiving), so it is refused with "archived".
export async function addTodo(
  db: Db,
  userId: string,
  tripId: string,
  input: CreateTodoInput,
): Promise<Todo | undefined | "archived"> {
  return db.transaction(async (tx) => {
    const [trip] = await tx
      .select({ id: trips.id })
      .from(trips)
      .where(and(eq(trips.id, tripId), editableBy(userId)))
      .for("share");
    if (!trip) return undefined;
    if (input.eventId) {
      const [event] = await tx
        .select({ holding: events.holding })
        .from(events)
        .where(and(eq(events.id, input.eventId), eq(events.tripId, tripId)))
        // Waits for an archiving that is in progress, then sees the Event as archived.
        .for("share");
      if (!event) return undefined;
      if (event.holding === "archive") return "archived";
    }
    await takeTripRoom(tx, tripId, "todos");
    const [row] = await tx
      .insert(todos)
      .values({ tripId, eventId: input.eventId, text: input.text, createdBy: userId })
      .returning();
    return toTodo(row!);
  });
}

export async function updateTodo(
  db: Db,
  userId: string,
  tripId: string,
  todoId: string,
  input: UpdateTodoInput,
): Promise<Todo | undefined> {
  if (!(await canEditTrip(db, userId, tripId))) return undefined;
  const [row] = await db
    .update(todos)
    .set(input)
    .where(and(eq(todos.id, todoId), eq(todos.tripId, tripId)))
    .returning();
  return row && toTodo(row);
}

export async function deleteTodo(db: Db, userId: string, tripId: string, todoId: string): Promise<true | undefined> {
  if (!(await canEditTrip(db, userId, tripId))) return undefined;
  const rows = await db
    .delete(todos)
    .where(and(eq(todos.id, todoId), eq(todos.tripId, tripId)))
    .returning({ id: todos.id });
  return rows.length > 0 ? true : undefined;
}
