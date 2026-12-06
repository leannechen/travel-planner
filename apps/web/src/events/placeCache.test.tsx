// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { Place } from "@travel-planner/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPlaces } from "../api/api";
import { usePlaces } from "./placeCache";
import { PreferencesProvider, usePreferences } from "../i18n/preferences";

vi.mock("../api/api", () => ({ getPlaces: vi.fn() }));

const place = (id: string): Place => ({ id, name: id, address: "", area: "", lat: 35, lng: 135 });

afterEach(() => vi.clearAllMocks());

describe("usePlaces", () => {
  it("looks places up, and keeps the same Map until the ids or what is known change", async () => {
    vi.mocked(getPlaces).mockImplementation(async (ids) => ids.map(place));
    const { result, rerender } = renderHook(({ ids }) => usePlaces(ids), { initialProps: { ids: ["cache-a", "cache-b"] }, wrapper: PreferencesProvider });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect([...result.current.places.keys()].sort()).toEqual(["cache-a", "cache-b"]);

    const first = result.current.places;
    // A new array with the same ids, in another order: nothing changed.
    rerender({ ids: ["cache-b", "cache-a"] });
    expect(result.current.places).toBe(first);

    rerender({ ids: ["cache-a"] });
    expect([...result.current.places.keys()]).toEqual(["cache-a"]);
    expect(result.current.places).not.toBe(first);
  });

  it("only asks for places it does not know yet, and says when a lookup failed", async () => {
    vi.mocked(getPlaces).mockRejectedValue(new Error("down"));
    const { result } = renderHook(() => usePlaces(["cache-missing"]), { wrapper: PreferencesProvider });
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.places.size).toBe(0);
  });

  it("looks places up again in the new language when the interface language changes", async () => {
    vi.mocked(getPlaces).mockImplementation(async (ids, language) => ids.map((id) => ({ ...place(id), name: `${language}:${id}` })));
    const { result } = renderHook(() => ({ ...usePlaces(["cache-lang"]), ...usePreferences() }), { wrapper: PreferencesProvider });
    await waitFor(() => expect(result.current.places.get("cache-lang")?.name).toBe("en:cache-lang"));

    act(() => result.current.setLanguage("zh"));
    // The old language's data stays up until the new one arrives, so the map does not empty.
    expect(result.current.places.get("cache-lang")?.name).toBe("en:cache-lang");
    await waitFor(() => expect(result.current.places.get("cache-lang")?.name).toBe("zh:cache-lang"));
    act(() => result.current.setLanguage("en"));
  });

  it("asks again for a place that was answered in another language", async () => {
    vi.mocked(getPlaces).mockImplementation(async (ids) => ids.map((id) => ({ ...place(id), language: "en" as const })));
    const { result } = renderHook(() => ({ ...usePlaces(["cache-fallback"]), ...usePreferences() }), { wrapper: PreferencesProvider });
    act(() => result.current.setLanguage("zh"));
    await waitFor(() => expect(result.current.places.has("cache-fallback")).toBe(true));
    vi.mocked(getPlaces).mockClear();

    renderHook(() => usePlaces(["cache-fallback"]), { wrapper: PreferencesProvider });
    await waitFor(() => expect(getPlaces).toHaveBeenCalledWith(["cache-fallback"], "zh"));
    act(() => result.current.setLanguage("en"));
  });
});
