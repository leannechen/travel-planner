import { dayColorIndex, type MapLine, type MapMarker, type Place } from "@travel-planner/shared";
import { Bookmark } from "lucide-react";
import { KindIcon } from "../events/kinds";

// What a map surface draws, with the place coordinates looked up and the label text translated.
export type PlacedMarker = {
  marker: MapMarker;
  place: Place;
  // What the marker is called: for screen readers and tooltips, and a departure's name label.
  label: string;
  // The selected name label's second line: the Day and time, or the Backlog.
  detail: string;
};
export type PlacedLine = { line: MapLine; from: Place; to: Place };

export type SurfaceProps = {
  markers: PlacedMarker[];
  lines: PlacedLine[];
  selectedEventId?: string;
  onSelect: (eventId: string) => void;
  // Changes when the map should fit its markers again (the filter changed, or "Fit all").
  fitKey: string;
  // Width in px at the right edge that the Event panel covers; markers are fitted left of it.
  rightInset: number;
};

// The Event panel is 26rem wide (styles.css), plus a little air.
export const PANEL_INSET_PX = 26 * 16 + 12;

// The CSS variable holding a Day's color (`--d1` to `--d8` in styles.css); gray for the Backlog.
export const dayColorVar = (position: number | null) => (position === null ? "var(--muted)" : `var(--d${dayColorIndex(position) + 1})`);

// A numbered mark's two colors, as CSS variables: the Day's color and the number drawn on it. The
// Backlog's marks have no number and take their colors from styles.css.
export const dayColorStyle = (position: number | null) => ({
  ["--pin" as string]: dayColorVar(position),
  ...(position !== null && { ["--pin-ink" as string]: `var(--d${dayColorIndex(position) + 1}-ink)` }),
});

// The Backlog's mark inside its dark gray square, on the map, its list and the legend: told from a
// Day by shape and icon, not by color alone.
export function BacklogIcon({ size }: { size: number }) {
  return <Bookmark size={size} fill="currentColor" aria-hidden="true" />;
}

// One marker: the Day's number in a circle colored by Day; the Backlog's mark in a rounded square;
// the transport icon for a departure. Its name label is the Event's title, with a second line when
// selected; a departure's shows only when selected, hovered or focused. Where a label goes is
// decided after drawing (mapLabels.ts). The element is exactly as big as the pin, so its center is
// the place. Used by both map surfaces (Google renders it to static markup for its marker content),
// so it must stay free of state.
export function Pin({ placed, selected }: { placed: PlacedMarker; selected: boolean }) {
  const { marker, label, detail } = placed;
  const kind = marker.role === "departure" ? "departure" : marker.dayId === null ? "backlog" : "day";
  return (
    <span className={`map-pin ${kind}${selected ? " selected" : ""}`} style={dayColorStyle(marker.dayPosition)} data-day={marker.dayPosition ?? undefined} data-order={marker.order ?? undefined}>
      <span className="map-pin-dot">
        {kind === "departure" ? (
          <KindIcon kind="transport" transportLabel={marker.event.transportLabel} size={13} />
        ) : kind === "day" ? (
          marker.order
        ) : (
          <BacklogIcon size={14} />
        )}
      </span>
      <span className={kind === "departure" && !selected ? "map-pin-label hover-only" : "map-pin-label"} aria-hidden="true">
        <span className="name">{kind === "departure" ? label : marker.event.title}</span>
        {selected && kind !== "departure" && <small>{detail}</small>}
      </span>
    </span>
  );
}

// The color a line is drawn in, read from the page so it follows the theme.
export function lineColor(line: MapLine): string {
  if (line.kind === "transport") return cssColor("--text");
  return cssColor(`--d${dayColorIndex(line.from.dayPosition ?? 1) + 1}`);
}

function cssColor(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#16223b";
}
