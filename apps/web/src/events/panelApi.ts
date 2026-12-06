import type { EventFields } from "@travel-planner/shared";

// What the page may ask of an open panel.
export type PanelApi = {
  // Whether the typed fields differ from what is saved (a new Event counts once something is typed).
  isDirty: () => boolean;
  // Saves them; false when the save failed or the fields are not valid.
  save: () => Promise<boolean>;
  // What is typed now, to keep it across a login redirect.
  fields: () => EventFields;
};
