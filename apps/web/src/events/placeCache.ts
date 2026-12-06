import { MAX_PLACE_IDS, type Place, type PlaceLanguage } from "@travel-planner/shared";
import { useEffect, useMemo, useState } from "react";
import { getPlaces } from "../api/api";
import { usePreferences } from "../i18n/preferences";

// Places by language and id, kept for the session so a panel reopened on the same Event shows the
// name at once.
const known = new Map<string, Place>();
const cacheKey = (language: PlaceLanguage, id: string) => `${language}:${id}`;

// A place answered in another language is kept under that one, so the asked one is tried again.
export const rememberPlaces = (places: Place[], language: PlaceLanguage) => places.forEach((p) => known.set(cacheKey(p.language ?? language, p.id), p));

// The place in the asked language, else in the other one until that has arrived.
const shown = (language: PlaceLanguage, id: string) => known.get(cacheKey(language, id)) ?? known.get(cacheKey(language === "en" ? "zh" : "en", id));

export type PlaceLookup = { status: "none" | "loading" | "found" | "missing" | "error"; place?: Place };

// The place for an id. "missing" means the provider no longer knows it, "error" that the lookup failed.
export function usePlace(id: string): PlaceLookup {
  const { language } = usePreferences();
  const [lookup, setLookup] = useState<PlaceLookup>(() => initial(id, language));
  useEffect(() => {
    setLookup(initial(id, language));
    if (!id || known.has(cacheKey(language, id))) return;
    let cancelled = false;
    getPlaces([id], language)
      .then((found) => {
        rememberPlaces(found, language);
        if (!cancelled) setLookup(found[0] ? { status: "found", place: found[0] } : { status: "missing" });
      })
      .catch(() => {
        if (!cancelled && !shown(language, id)) setLookup({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [id, language]);
  return lookup;
}

// Several places at once (the Map View). Ids the provider does not know are left out; `failed` is
// true when a lookup did not come through, so the map can say some places are missing.
export function usePlaces(ids: string[]): { places: Map<string, Place>; loading: boolean; failed: boolean } {
  const { language } = usePreferences();
  // The ids, one per line, after the language: a change of either looks the places up again.
  const key = [language, ...[...new Set(ids)].sort()].join("\n");
  const [version, bump] = useState(0);
  const [state, setState] = useState({ key: "", failed: false });
  useEffect(() => {
    const missing = key.split("\n").slice(1).filter((id) => !known.has(cacheKey(language, id)));
    if (missing.length === 0) {
      setState({ key, failed: false });
      return;
    }
    let cancelled = false;
    const chunks: string[][] = [];
    for (let i = 0; i < missing.length; i += MAX_PLACE_IDS) chunks.push(missing.slice(i, i + MAX_PLACE_IDS));
    Promise.allSettled(chunks.map((chunk) => getPlaces(chunk, language).then((found) => rememberPlaces(found, language)))).then((results) => {
      if (cancelled) return;
      setState({ key, failed: results.some((r) => r.status === "rejected") });
      bump((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  // The same Map until the ids or what is known change, so callers can use it as a dependency.
  const places = useMemo(() => {
    const found = new Map<string, Place>();
    for (const id of key.split("\n").slice(1)) {
      const place = shown(language, id);
      if (place) found.set(id, place);
    }
    return found;
    // `version` changes when lookups finish and `known` has grown.
  }, [key, version]);
  return { places, loading: state.key !== key, failed: state.failed && state.key === key };
}

function initial(id: string, language: PlaceLanguage): PlaceLookup {
  if (!id) return { status: "none" };
  const place = shown(language, id);
  return place ? { status: "found", place } : { status: "loading" };
}
