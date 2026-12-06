import type { Todo, Trip } from "@travel-planner/shared";
import type { Dispatch, SetStateAction } from "react";
import { addTodo, deleteTodo, updateTodo } from "../api/api";

type Deps = {
  setTrips: Dispatch<SetStateAction<Trip[] | undefined>>;
  // Runs a change, showing its failure as the page's save error and passing it on.
  failing: <T>(action: () => Promise<T>) => Promise<T>;
};

// The Todos of the Trips on the page. Adding passes a failure on, so the form keeps what was typed;
// ticking and deleting only show it.
export function useTodos({ setTrips, failing }: Deps) {
  function setTripTodos(tripId: string, change: (todos: Todo[]) => Todo[]) {
    setTrips((current) => current?.map((trip) => (trip.id === tripId ? { ...trip, todos: change(trip.todos) } : trip)));
  }

  const handleAddTodo = (tripId: string, text: string, eventId: string | null) =>
    failing(async () => {
      const todo = await addTodo(tripId, text, eventId);
      setTripTodos(tripId, (todos) => [...todos, todo]);
    });

  const handleToggleTodo = (tripId: string, todo: Todo) =>
    failing(async () => {
      const saved = await updateTodo(tripId, todo.id, { done: !todo.done });
      setTripTodos(tripId, (todos) => todos.map((t) => (t.id === saved.id ? saved : t)));
    }).catch(() => undefined);

  const handleDeleteTodo = (tripId: string, todo: Todo) =>
    failing(async () => {
      await deleteTodo(tripId, todo.id);
      setTripTodos(tripId, (todos) => todos.filter((t) => t.id !== todo.id));
    }).catch(() => undefined);

  return { setTripTodos, handleAddTodo, handleToggleTodo, handleDeleteTodo };
}
