import {
  isWebUrl,
  MAX_DURATION_MINUTES,
  MAX_NIGHTS,
  showsBookingLink,
  showsContact,
  TRANSPORT_LABELS,
  type EventFields,
} from "@travel-planner/shared";
import type { ReactNode } from "react";
import { useT } from "../i18n/preferences";
import { transportKey } from "./kinds";
import { PlaceField } from "./PlaceField";

// The parts of the Event panel's form that differ by kind. Each is given the typed fields and the
// panel's change(), which is the only way they are written.
type FieldProps = { fields: EventFields; change: (next: Partial<EventFields>) => void };

// A Lodging: its check-in Day, then nights and check-in/check-out times instead of a start and duration.
export function LodgingFields({ fields, change, dayField, phone }: FieldProps & { dayField: ReactNode; phone: boolean }) {
  const t = useT();
  return (
    <>
      {dayField}
      {phone && <p className="hint">{t("event.checkInDayHint")}</p>}
      <label>
        {t("event.nights")}
        <input
          type="number"
          min={1}
          max={MAX_NIGHTS}
          value={fields.nights}
          onChange={(e) => change({ nights: e.target.value })}
        />
      </label>
      <label>
        {t("event.checkIn")}
        <input
          type="time"
          value={fields.checkIn}
          onChange={(e) => change({ checkIn: e.target.value })}
        />
      </label>
      <label>
        {t("event.checkOut")}
        <input
          type="time"
          value={fields.checkOut}
          onChange={(e) => change({ checkOut: e.target.value })}
        />
      </label>
    </>
  );
}

// Any other kind: its Day and times. A Transport on a Day has a departure and an arrival instead of
// a start and a duration; in a holding area only the duration is shown. Every Transport has a type.
export function TimeFields({
  fields,
  change,
  dayField,
  phone,
  held,
  arrivesNextDay,
}: FieldProps & { dayField: ReactNode; phone: boolean; held: boolean; arrivesNextDay: boolean }) {
  const t = useT();
  return (
    <>
      <div className={fields.kind === "transport" && !held ? "when-row two-times" : "when-row"}>
        {dayField}
        {!held && (
          <label>
            {fields.kind === "transport" ? t("event.departure") : t("event.start")}
            <input
              type="time"
              value={fields.start}
              onChange={(e) => change({ start: e.target.value })}
            />
          </label>
        )}
        {fields.kind === "transport" && !held ? (
          <label>
            {t("event.arrival")}
            <input
              type="time"
              value={fields.arrival}
              onChange={(e) => change({ arrival: e.target.value })}
            />
            {arrivesNextDay && <span className="hint">{t("event.nextDay")}</span>}
          </label>
        ) : (
          <label>
            {t("event.duration")}
            <input
              type="number"
              min={1}
              max={MAX_DURATION_MINUTES}
              value={fields.duration}
              onChange={(e) => change({ duration: e.target.value })}
            />
          </label>
        )}
      </div>
      {phone && <p className="hint">{t("event.dayHint")}</p>}
      {fields.kind === "transport" && (
        <label>
          {t("event.transportType")}
          <select
            value={fields.transportLabel}
            onChange={(e) => change({ transportLabel: e.target.value })}
          >
            <option value="">{t("event.none")}</option>
            {TRANSPORT_LABELS.map((label) => (
              <option key={label} value={label}>
                {t(transportKey(label))}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

// A Transport goes from one place to another; every other kind has one place.
export function PlaceFields({ fields, change }: FieldProps) {
  const t = useT();
  return fields.kind === "transport" ? (
    <>
      <PlaceField
        label={t("place.from")}
        optional
        value={fields.placeId}
        onChange={(placeId) => change({ placeId })}
      />
      <PlaceField
        label={t("place.to")}
        optional
        value={fields.destinationId}
        onChange={(destinationId) => change({ destinationId })}
      />
    </>
  ) : (
    <PlaceField
      label={t("place.location")}
      value={fields.placeId}
      onChange={(placeId) => change({ placeId })}
    />
  );
}

// Only for the kinds that are booked.
export function BookingLinkField({ fields, change }: FieldProps) {
  const t = useT();
  if (!showsBookingLink(fields.kind)) return null;
  return (
    <label>
      {t("event.bookingLink")}
      <input
        type="url"
        value={fields.bookingUrl}
        onChange={(e) => change({ bookingUrl: e.target.value })}
      />
      {isWebUrl(fields.bookingUrl.trim()) && (
        <a href={fields.bookingUrl.trim()} target="_blank" rel="noreferrer">
          {t("event.openLink")}
        </a>
      )}
    </label>
  );
}

// Only for the kinds that have someone to contact. `open` is whether it starts unfolded.
export function ContactFields({ fields, change, open }: FieldProps & { open: boolean }) {
  const t = useT();
  if (!showsContact(fields.kind)) return null;
  return (
    <details className="contact" open={open}>
      <summary>{t("event.contact")}</summary>
      <label>
        {t("event.phone")}
        <input type="tel" value={fields.phone} onChange={(e) => change({ phone: e.target.value })} />
      </label>
      <label>
        {t("event.email")}
        <input type="email" value={fields.email} onChange={(e) => change({ email: e.target.value })} />
      </label>
      <label>
        {t("event.website")}
        <input type="url" value={fields.website} onChange={(e) => change({ website: e.target.value })} />
        {isWebUrl(fields.website.trim()) && (
          <a href={fields.website.trim()} target="_blank" rel="noreferrer">
            {t("event.openWebsite")}
          </a>
        )}
      </label>
    </details>
  );
}
