import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import { useCallback, useEffect, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { placeMapLabels } from "./mapLabels";
import { lineColor, Pin, type SurfaceProps } from "./mapPins";
import { usePreferences, useT } from "../i18n/preferences";

// The browser key for the Maps JavaScript API. It is a different key from the server's
// GOOGLE_MAPS_API_KEY: restrict it to this site's addresses and to the Maps JavaScript API.
export const GOOGLE_MAPS_BROWSER_KEY: string | undefined = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || undefined;

// Advanced markers need a map id; Google's demo id works without a styled map of our own.
const MAP_ID: string = import.meta.env.VITE_GOOGLE_MAP_ID || "DEMO_MAP_ID";

const DASH = { path: "M 0,-1 0,1", strokeOpacity: 1, scale: 3 };

// The loader takes its options once per page (later calls only log a warning), so the language of
// the first visit to the Map View stays for the page.
let configured = false;
function configure(language: string) {
  if (configured) return;
  configured = true;
  setOptions({ key: GOOGLE_MAPS_BROWSER_KEY!, v: "weekly", language: language === "zh" ? "zh-TW" : "en" });
}

type Overlays = { markers: google.maps.marker.AdvancedMarkerElement[]; lines: google.maps.Polyline[] };

export function GoogleMapSurface({ markers, lines, selectedEventId, onSelect, fitKey, rightInset }: SurfaceProps) {
  const t = useT();
  const { language } = usePreferences();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | undefined>(undefined);
  const overlays = useRef<Overlays>({ markers: [], lines: [] });
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  // The latest click handler, so markers drawn earlier call the current one.
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    let cancelled = false;
    configure(language);
    Promise.all([importLibrary("maps"), importLibrary("marker")]).then(
      ([{ Map }]) => {
        if (cancelled || !box.current) return;
        map.current = new Map(box.current, { mapId: MAP_ID, center: { lat: 35, lng: 135 }, zoom: 5, clickableIcons: false, streetViewControl: false, mapTypeControl: false, fullscreenControl: false });
        setReady(true);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const inset = useRef(rightInset);
  inset.current = rightInset;
  // Google puts a marker on screen a moment after it is made or the map moves.
  const frame = useRef(0);
  const placeLabels = useCallback(() => {
    cancelAnimationFrame(frame.current);
    // Markers not on screen yet are tried again for a while; one outside the view may never be.
    let tries = 30;
    const attempt = () => {
      if (!box.current) return;
      placeMapLabels(box.current, inset.current);
      const waiting = overlays.current.markers.some((m) => !(m.content as Node | null)?.isConnected);
      if (waiting && --tries > 0) frame.current = requestAnimationFrame(attempt);
    };
    frame.current = requestAnimationFrame(attempt);
  }, []);
  useEffect(() => {
    if (!ready || !map.current) return;
    // After every pan, zoom and change of size.
    const listener = map.current.addListener("idle", placeLabels);
    return () => {
      listener.remove();
      cancelAnimationFrame(frame.current);
    };
  }, [ready, placeLabels]);
  // The panel covers part of the map without moving it.
  useEffect(() => {
    if (ready) placeLabels();
  }, [ready, rightInset, placeLabels]);

  // Draw the markers and lines again whenever they, or the selection, change.
  useEffect(() => {
    const current = map.current;
    if (!ready || !current) return;
    for (const m of overlays.current.markers) m.map = null;
    for (const l of overlays.current.lines) l.setMap(null);
    const next: Overlays = { markers: [], lines: [] };
    for (const { line, from, to } of lines) {
      const color = lineColor(line);
      const dashed = line.kind === "order";
      next.lines.push(
        new google.maps.Polyline({
          map: current,
          path: [from, to],
          clickable: false,
          strokeColor: color,
          strokeWeight: dashed ? 3 : 1.5,
          strokeOpacity: dashed ? 0 : 1,
          icons: dashed ? [{ icon: { ...DASH, strokeColor: color }, offset: "0", repeat: "14px" }] : undefined,
        }),
      );
    }
    for (const placed of markers) {
      const selected = placed.marker.event.id === selectedEventId;
      const content = document.createElement("div");
      content.className = "map-pin-content";
      content.innerHTML = renderToStaticMarkup(<Pin placed={placed} selected={selected} />);
      const marker = new google.maps.marker.AdvancedMarkerElement({
        map: current,
        position: placed.place,
        content,
        title: placed.label,
        gmpClickable: true,
        zIndex: selected ? 2 : 1,
        // The pin's center, not its bottom edge, is on the place.
        anchorLeft: "-50%",
        anchorTop: "-50%",
      });
      // A hovered or focused marker's label shows above its neighbors.
      const raised = { pointer: false, focus: false };
      const raise = (by: keyof typeof raised, on: boolean) => () => {
        raised[by] = on;
        marker.zIndex = raised.pointer || raised.focus ? 3 : selected ? 2 : 1;
      };
      marker.addEventListener("pointerenter", raise("pointer", true));
      marker.addEventListener("pointerleave", raise("pointer", false));
      marker.addEventListener("focusin", raise("focus", true));
      marker.addEventListener("focusout", raise("focus", false));
      marker.addEventListener("gmp-click", () => select.current(placed.marker.event.id));
      next.markers.push(marker);
    }
    overlays.current = next;
    placeLabels();
  }, [ready, markers, lines, selectedEventId, placeLabels]);

  // Fit the markers when the filter changes, not on every selection.
  const latest = useRef(markers);
  latest.current = markers;
  useEffect(() => {
    const current = map.current;
    if (!ready || !current || latest.current.length === 0) return;
    const bounds = new google.maps.LatLngBounds();
    for (const { place } of latest.current) bounds.extend(place);
    current.fitBounds(bounds, { top: 72, bottom: 72, left: 72, right: 72 + inset.current });
    // A single place would zoom in as far as it goes.
    google.maps.event.addListenerOnce(current, "idle", () => {
      if ((current.getZoom() ?? 0) > 16) current.setZoom(16);
    });
  }, [ready, fitKey]);

  return (
    <div className="google-map-box">
      <div ref={box} className="google-map" />
      {failed && <p role="alert" className="map-error">{t("map.loadFailed")}</p>}
    </div>
  );
}
