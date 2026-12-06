// The texts of Todos. Merged into one table in ../messages.ts.

export const en = {
  "todo.panel": "Todos",
  "todo.trip": "Trip",
  "todo.tripList": "Trip Todos",
  "todo.addTrip": "Add a Trip Todo",
  "todo.ofEvent": "Todos of {title}",
  "todo.delete": "Delete Todo “{text}”",
} as const;

export const zh: Record<keyof typeof en, string> = {
  "todo.panel": "待辦",
  "todo.trip": "旅程",
  "todo.tripList": "旅程待辦",
  "todo.addTrip": "新增旅程待辦",
  "todo.ofEvent": "{title} 的待辦",
  "todo.delete": "刪除待辦「{text}」",
};
