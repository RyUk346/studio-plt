/* Everything on the screen and in the admin panel is in UK time, the studio's,
   whatever time zone the computer is in. */
const TIME_ZONE = "Europe/London";

const partsFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const dayFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
});
const clockFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
});

// A moment in ms → the value a datetime-local input takes.
export function toUkInput(ms) {
  const p = Object.fromEntries(
    partsFormat.formatToParts(ms).map(({ type, value }) => [type, value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// A datetime-local value read as UK time → ms, or NaN when it's incomplete.
export function fromUkInput(value) {
  const wallClock = Date.parse(`${value}Z`);
  if (Number.isNaN(wallClock)) return NaN;
  // The UK is 0 or 1 hour ahead of UTC. Checking twice settles the hours
  // around a clock change.
  const offsetAt = (ms) => Date.parse(`${toUkInput(ms)}Z`) - Math.floor(ms / 60000) * 60000;
  return wallClock - offsetAt(wallClock - offsetAt(wallClock));
}

export function formatUkRange(from, to) {
  const sameDay = dayFormat.format(from) === dayFormat.format(to);
  const end = `${sameDay ? "" : `${dayFormat.format(to)}, `}${clockFormat.format(to)}`;
  return `${dayFormat.format(from)}, ${clockFormat.format(from)} to ${end}`;
}

// Midnights between now and a YYYY-MM-DD date in the UK: 1 the day before,
// 0 on the day, negative after it.
export function daysUntil(date, now) {
  return Math.round((Date.parse(date) - Date.parse(toUkInput(now).slice(0, 10))) / 86_400_000);
}

// Minutes until a YYYY-MM-DD date starts in the UK. A started minute counts, so
// it's 1 until the very end.
export function minutesUntil(date, now) {
  return Math.ceil((fromUkInput(`${date}T00:00`) - now) / 60_000);
}
