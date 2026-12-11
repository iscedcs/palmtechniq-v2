/**
 * Exam times are typed as wall-clock times ("10:00 on 10 Dec") in the exam's
 * own timezone, never the browser's. A tutor whose laptop is set to the wrong
 * zone used to schedule a 10am Lagos exam for 7pm, because the datetime-local
 * value was read in the laptop's zone while emails were written in Lagos time.
 *
 * Safe on both server and client: it only uses Intl.
 */

export const DEFAULT_EXAM_TIMEZONE = "Africa/Lagos";

export const EXAM_TIMEZONES: { value: string; label: string }[] = [
  { value: "Africa/Lagos", label: "West Africa Time (Lagos)" },
  { value: "Africa/Accra", label: "Ghana (Accra)" },
  { value: "Africa/Nairobi", label: "East Africa Time (Nairobi)" },
  { value: "Africa/Johannesburg", label: "South Africa (Johannesburg)" },
  { value: "Africa/Cairo", label: "Egypt (Cairo)" },
  { value: "Europe/London", label: "UK (London)" },
  { value: "Europe/Berlin", label: "Central Europe (Berlin)" },
  { value: "America/New_York", label: "US Eastern (New York)" },
  { value: "America/Chicago", label: "US Central (Chicago)" },
  { value: "America/Los_Angeles", label: "US Pacific (Los Angeles)" },
  { value: "Asia/Dubai", label: "Gulf (Dubai)" },
  { value: "Asia/Kolkata", label: "India (Kolkata)" },
  { value: "UTC", label: "UTC" },
];

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function timezoneLabel(tz: string): string {
  return EXAM_TIMEZONES.find((z) => z.value === tz)?.label ?? tz;
}

/** The wall-clock parts of an instant as seen in `tz`. */
function partsIn(date: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

/** How far `tz` is ahead of UTC at this instant, in milliseconds. */
function offsetAt(date: Date, tz: string): number {
  const p = partsIn(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** "YYYY-MM-DDTHH:mm" for a datetime-local input, as the clock reads in `tz`. */
export function toZonedInput(date: Date | string | null | undefined, tz: string): string {
  if (!date) return "";
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const p = partsIn(d, tz);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** The instant at which the clock in `tz` reads `value` ("YYYY-MM-DDTHH:mm"). */
export function fromZonedInput(value: string, tz: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // Guess with the offset at the wall time, then correct once for a DST edge.
  let instant = wall - offsetAt(new Date(wall), tz);
  instant = wall - offsetAt(new Date(instant), tz);
  return new Date(instant);
}
