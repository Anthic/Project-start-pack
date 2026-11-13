/**
 * Event times are entered and shown in Pacific time (the client teaches on Pacific time),
 * and stored as UTC instants. No date library is needed: Intl knows the clock changes.
 */
export const EVENT_TIMEZONE = "America/Los_Angeles";

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: EVENT_TIMEZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const partsOf = (instant: Date) => {
  const out: Record<string, number> = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== "literal") out[part.type] = Number(part.value);
  }
  return out;
};

/** How far Pacific time is from UTC at this instant, in milliseconds (negative in the US). */
const offsetMs = (instant: Date) => {
  const p = partsOf(instant);
  const asIfUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asIfUtc - (instant.getTime() - instant.getUTCMilliseconds());
};

const pad = (n: number) => String(n).padStart(2, "0");

export interface PacificParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
}

/** The Pacific wall-clock date and time of an instant. */
export const toPacific = (instant: Date): PacificParts => {
  const p = partsOf(instant);
  return {
    date: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
    time: `${pad(p.hour)}:${pad(p.minute)}`,
  };
};

/**
 * Turns a Pacific date and time into the UTC instant. Returns null for a time that does not
 * exist (the hour skipped when clocks go forward). A time that happens twice (clocks go
 * back) resolves to its first occurrence.
 */
export const pacificToUtc = (date: string, time: string): Date | null => {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const naive = Date.UTC(y, m - 1, d, hh, mm);

  const first = naive - offsetMs(new Date(naive));
  const second = naive - offsetMs(new Date(first));
  const result = new Date(second);

  const back = toPacific(result);
  if (back.date !== date || back.time !== time) return null;
  return result;
};

/** The calendar date after `date`, as YYYY-MM-DD (pure date arithmetic, no time zone involved). */
export const nextDate = (date: string): string => {
  const [y, m, d] = date.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
};
