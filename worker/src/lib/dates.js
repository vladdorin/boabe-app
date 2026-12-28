// Calendar arithmetic in Europe/Bucharest with Intl only (Workers run in UTC and have no TZ setting).
// The browser apps compute offer days in the phone's local time, which for our customers is Romania;
// these helpers make the Worker count days the same way.

export const TZ = 'Europe/Bucharest';

const fmtCache = new Map();
function formatter(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
    }));
  }
  return fmtCache.get(tz);
}

// Wall-clock fields of an instant in tz (month is 0-based, like Date).
export function wall(date, tz = TZ) {
  const p = {};
  for (const part of formatter(tz).formatToParts(date)) p[part.type] = part.value;
  return { y: +p.year, m: +p.month - 1, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second, ms: date.getTime() % 1000 < 0 ? date.getTime() % 1000 + 1000 : date.getTime() % 1000 };
}

function offsetMs(t, tz) {
  const w = wall(new Date(t), tz);
  return Date.UTC(w.y, w.m, w.d, w.h, w.mi, w.s, w.ms) - t;
}

// The instant whose wall clock in tz reads the given fields (fields may overflow, like Date.UTC).
export function fromWall(y, m, d, h = 0, mi = 0, s = 0, ms = 0, tz = TZ) {
  const guess = Date.UTC(y, m, d, h, mi, s, ms);
  let t = guess - offsetMs(guess, tz);
  const off2 = offsetMs(t, tz);
  if (guess - off2 !== t) t = guess - off2;
  return new Date(t);
}

// "YYYY-MM-DD" of today (or of the given instant) in Bucharest.
export function dayString(date = new Date(), tz = TZ) {
  const w = wall(date, tz);
  return w.y + '-' + String(w.m + 1).padStart(2, '0') + '-' + String(w.d).padStart(2, '0');
}

export const todayBucharest = (now = new Date()) => dayString(now, TZ);

// Long Romanian date ("14 februarie") of a YYYY-MM-DD string or a Date.
export function fmtDayRo(v) {
  const d = typeof v === 'string' ? new Date(v + 'T12:00:00Z') : v;
  return d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', timeZone: TZ });
}
