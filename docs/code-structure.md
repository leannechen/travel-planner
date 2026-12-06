# Code structure

Where a new file goes, and what may import what. The lint config (`eslint.config.js`) enforces the
import rules marked **(lint)**.

## The packages

- `packages/shared` — what the API and the web app share: zod schemas and the rules both follow.
  - `src/schemas/<noun>.ts` — the schemas by noun (event, trip, todo, note, place, seed, generation,
    sharing, live, http). `schemas/common.ts` holds fields several schemas use; of it, only
    `MAX_NIGHTS` is exported.
  - `src/limits.ts` — usage limits (per minute, per day, in total). The size of a field
    (`MAX_NIGHTS`, `MAX_NOTE_LENGTH`) stays with the schemas, not in `limits.ts`.
  - `src/<rule>.ts` — logic modules, one concept each (`legs.ts`, `event-save.ts`, `time-layout.ts`…).
    They import the schema file they need, never `./index`.
  - `src/index.ts` only re-exports. Import the package as `@travel-planner/shared`.
- `apps/api` and `apps/web` — below.

## The API (`apps/api/src`)

One folder per feature: `trips/`, `events/`, `todos/`, `notes/`, `legs/`, `places/`, `sharing/`,
`auth/`, `generation/`, `backup/`, `quota/`; `db/` is the schema and client.

- `<noun>.service.ts` — database work for one noun; no Express.
- `<feature>.routes.ts` — an Express `Router` for the feature, built from the `AppContext`
  (`app-context.ts`). Shared request schemas are in `http.ts`.
- `app.ts` only puts things in order: body parsing, the public routes, `authenticate`, the live
  middleware, the feature routers, serving the web build, the error handler. Routes that need no login go before
  `authenticate` (see `publicSharingRoutes`).
- New route tests are named `<feature>.routes.test.ts`, next to the router (some older ones are named
  after the module, e.g. `sharing.test.ts`); helpers are in `apps/api/test/`.

## The web app (`apps/web/src`)

- The root holds only `main.tsx`, `App.tsx` (which page to show), `styles.css`, `vite-env.d.ts` and the `App.*.test.tsx`
  integration tests.
- One folder per feature: `trips/`, `timeline/`, `events/`, `legs/`, `map/`, `notes/`, `todos/`,
  `sharing/`, `live/`, `generation/`, `landing/`, `auth/`. A feature's components, hooks
  (`useX.ts`) and logic sit together; its tests sit next to the file they test.
- Shared layers, used by every feature: `ui/` (generic components), `i18n/` (texts and preferences),
  `api/` (requests to the API). **(lint)** They never import a feature folder or `App.tsx`.
- `test/` — test helpers (`test-helpers.tsx`, kebab-case like the API's `test/test-app.ts`).
- `trips/Workspace.tsx` puts the page together: it calls the feature hooks and lays out their
  components. State and handlers belong in the feature's hook, not in Workspace.
- Texts: `i18n/messages/<part>.ts`, with the English and the Chinese table side by side. A new key
  prefix goes in the part it belongs to; each key lives in one part only (a test checks).

## Naming and imports

- In the web app, a file named after one component is PascalCase (`EventPanel.tsx`). Any other file is
  camelCase (`dropPreview.ts`), even when it also exports small components next to hooks or helpers
  (`eventImage.tsx`, `kinds.tsx`). The API and shared use kebab-case (`event-rows.ts`).
- Import files directly; no `index.ts` barrels in the apps.
- A type that a hook or module needs goes in its own module, not in a component file
  (`events/panelApi.ts`, `timeline/timeScale.ts`).
- **(lint)** No import cycles, except through `import type`.
