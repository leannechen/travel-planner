import { healthResponseSchema } from "@travel-planner/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startTestApp } from "../test/test-app";
import { fakePlaceProvider } from "./places/places";

let app: Awaited<ReturnType<typeof startTestApp>>;

beforeAll(async () => {
  app = await startTestApp();
});

beforeEach(async () => {
  await app.reset();
});

afterAll(() => app.stop());

describe("GET /api/health", () => {
  it("returns the shared health payload", async () => {
    const res = await fetch(`${app.baseUrl}/api/health`);
    expect(healthResponseSchema.parse(await res.json())).toEqual({ status: "ok" });
  });
});

describe("an error nobody expected", () => {
  it("answers 500 with a plain message, never the stack", async () => {
    const broken = await startTestApp({ ...fakePlaceProvider(), search: () => Promise.reject(new TypeError("secret detail at /srv/app.ts")) });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await broken.reset();
      const res = await fetch(`${broken.baseUrl}/api/places/search?q=x`);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "Internal error" });
      expect(log).toHaveBeenCalled();
    } finally {
      log.mockRestore();
      await broken.stop();
    }
  });

  it("still answers 400 for a request body that is not JSON", async () => {
    await app.reset();
    const res = await fetch(`${app.baseUrl}/api/trips`, { method: "POST", headers: { "content-type": "application/json" }, body: "{bad" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid request" });
  });
});
