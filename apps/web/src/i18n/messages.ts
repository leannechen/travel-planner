// Interface texts in English and Traditional Chinese. The terms follow the mapping in
// docs/design-spec.md §5. `_one` / `_other` give the plural forms for a `count`; Chinese has one form.

import * as auth from "./messages/auth";
import * as events from "./messages/events";
import * as generation from "./messages/generation";
import * as landing from "./messages/landing";
import * as legs from "./messages/legs";
import * as map from "./messages/map";
import * as notes from "./messages/notes";
import * as sharing from "./messages/sharing";
import * as timeline from "./messages/timeline";
import * as todos from "./messages/todos";
import * as trips from "./messages/trips";
import * as ui from "./messages/ui";

// Each part of the interface keeps its texts in messages/<part>.ts; the parts' keys never overlap.
export const en = {
  ...auth.en,
  ...events.en,
  ...generation.en,
  ...landing.en,
  ...legs.en,
  ...map.en,
  ...notes.en,
  ...sharing.en,
  ...timeline.en,
  ...todos.en,
  ...trips.en,
  ...ui.en,
} as const;

type FullKey = keyof typeof en;
// A key to look up: a plain key, or the base of a `_one` / `_other` pair (used with a `count`).
type PluralBase<K> = K extends `${infer B}_${"one" | "other"}` ? B : never;
export type MessageKey = Exclude<FullKey, `${string}_${"one" | "other"}`> | PluralBase<FullKey>;

export const zh: Record<FullKey, string> = {
  ...auth.zh,
  ...events.zh,
  ...generation.zh,
  ...landing.zh,
  ...legs.zh,
  ...map.zh,
  ...notes.zh,
  ...sharing.zh,
  ...timeline.zh,
  ...todos.zh,
  ...trips.zh,
  ...ui.zh,
};
