/** Every ISO 8601 form `@IsDateString()` accepts: a calendar, week or ordinal date, with or without the separators, then
 *  an optional time and an optional offset. JavaScript's own parser reads only some of them. */
const ISO_VALUE = new RegExp(
  [
    /^([+-]?\d{4})/, // year
    /(?:-?(?:W(0[1-9]|[1-4]\d|5[0-3])(?:-?([1-7]))?|(\d{3})|(0[1-9]|1[0-2])(?:-?(\d{2}))?))?/, // week and weekday, day of the year, or month and day
    /(?:[T\s](?:([01]\d|2[0-4])(?::?([0-5]\d)(?::?([0-5]\d))?)?(?:[.,](\d+))?)?)?/, // time, its last unit with a decimal part
    /(?:Z|([+-])([01]\d|2[0-3])(?::?([0-5]\d))?)?$/, // offset
  ]
    .map((part) => part.source)
    .join(""),
  "i",
);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Midnight UTC of a calendar day. `Date.UTC` reads the years 0 to 99 as 1900 to 1999; this does not. */
const utcDay = (year: number, month: number, day: number): number => new Date(0).setUTCFullYear(year, month, day);

/** The Monday of ISO week 1, the week that holds 4 January. */
function firstMonday(year: number): number {
  const fourth = utcDay(year, 0, 4);
  return fourth - ((new Date(fourth).getUTCDay() + 6) % 7) * DAY;
}

/** An ISO value as an instant, in milliseconds; one without an offset is UTC, as Neo4j stores it. NaN when it is not
 *  ISO, or names a day or an hour that does not exist. */
export function isoInstant(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  const match = ISO_VALUE.exec(String(value));
  if (!match) return NaN;
  const [, yearText, week, weekday, ordinal, month, day, hours, minutes, seconds, fraction, sign, ...offset] = match;
  const year = Number(yearText);

  let date: number;
  if (week) {
    date = firstMonday(year) + ((Number(week) - 1) * 7 + Number(weekday ?? 1) - 1) * DAY;
    // Most years have no week 53.
    if (date >= firstMonday(year + 1)) return NaN;
  } else if (ordinal) {
    date = utcDay(year, 0, Number(ordinal));
    if (new Date(date).getUTCFullYear() !== year) return NaN;
  } else {
    date = utcDay(year, Number(month ?? 1) - 1, Number(day ?? 1));
    // 30 February would roll into March.
    if (new Date(date).getUTCDate() !== Number(day ?? 1)) return NaN;
  }

  // A decimal part belongs to the last unit written.
  const unit = seconds ? 1000 : minutes ? MINUTE : HOUR;
  const time =
    Number(hours ?? 0) * HOUR +
    Number(minutes ?? 0) * MINUTE +
    Number(seconds ?? 0) * 1000 +
    Number(`0.${fraction ?? 0}`) * unit;
  // Whole milliseconds, as they are stored, so two instants that would be stored alike compare equal. The rounding
  // first removes the noise of the sum: 0.57 s is 570 ms, not 569.
  const milliseconds = Math.floor(Math.round(time * 1e6) / 1e6);
  // 24:00 is the end of the day; nothing is later.
  if (time > DAY) return NaN;

  const [offsetHours, offsetMinutes] = offset;
  const shift = Number(offsetHours ?? 0) * HOUR + Number(offsetMinutes ?? 0) * MINUTE;
  return date + milliseconds - (sign === "-" ? -shift : shift);
}
