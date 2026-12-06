import { createTodoInputSchema, updateTodoInputSchema } from "@travel-planner/shared";
import express from "express";
import { z } from "zod";
import type { AppContext } from "../app-context";
import { tripParamsSchema } from "../http";
import { addTodo, deleteTodo, updateTodo } from "./todos.service";

const todoParamsSchema = z.object({ tripId: z.uuid(), todoId: z.uuid() });

export function todosRoutes(ctx: AppContext): express.Router {
  const { db } = ctx;
  const router = express.Router();

  router.post("/trips/:tripId/todos", async (req, res) => {
    const { tripId } = tripParamsSchema.parse(req.params);
    const input = createTodoInputSchema.parse(req.body);
    const result = await addTodo(db, res.locals.userId, tripId, input);
    if (!result) {
      res.status(404).json({ error: "Event not found" });
      return;
    }
    if (result === "archived") {
      res.status(409).json({ error: "An archived Event has no Todos" });
      return;
    }
    res.status(201).json(result);
  });

  router.patch("/trips/:tripId/todos/:todoId", async (req, res) => {
    const { tripId, todoId } = todoParamsSchema.parse(req.params);
    const input = updateTodoInputSchema.parse(req.body);
    const result = await updateTodo(db, res.locals.userId, tripId, todoId, input);
    if (!result) {
      res.status(404).json({ error: "Todo not found" });
      return;
    }
    res.json(result);
  });

  router.delete("/trips/:tripId/todos/:todoId", async (req, res) => {
    const { tripId, todoId } = todoParamsSchema.parse(req.params);
    if (!(await deleteTodo(db, res.locals.userId, tripId, todoId))) {
      res.status(404).json({ error: "Todo not found" });
      return;
    }
    res.status(204).end();
  });

  return router;
}
