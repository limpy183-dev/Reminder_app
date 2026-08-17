/* When does a reminder fire next? Pure functions, no Electron — see tools/smoke.js. */
const MIN = 60000;
const DAY = 86400000;

// Local calendar date as YYYY-MM-DD. toISOString() would give the UTC day,
// which is the wrong date either side of midnight in any non-UTC timezone.
function isoDate(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hm(str) {
  const [h, m] = String(str || '00:00').split(':').map(Number);
  return { h: h || 0, m: m || 0 };
}

// day 0 of the next month is the last day of this one
const daysInMonth = (year, month) => new Date(year, month + 1, 0).getDate();

function atTime(dateMs, timeStr) {
  const { h, m } = hm(timeStr);
  const d = new Date(dateMs);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

// Next fire time strictly after `from`, or null when the reminder is finished.
function computeNext(r, from) {
  const rep = r.repeat || { type: 'once' };
  const until = rep.until ? new Date(rep.until + 'T23:59:59').getTime() : Infinity;
  let next = null;

  if (rep.type === 'once') {
    const base = r.date ? new Date(r.date + 'T00:00:00').getTime() : from;
    const t = atTime(base, r.time);
    next = t > from ? t : null;
  } else if (rep.type === 'interval') {
    const every = Math.max(1, rep.every || 30) * MIN;
    const anchor = r.anchor || atTime(from, r.time);
    next = anchor + Math.max(0, Math.floor((from - anchor) / every) + 1) * every;
    if (next <= from) next += every;
    if (rep.window) {
      const a = hm(rep.window.from), b = hm(rep.window.to);
      const s = a.h * 60 + a.m, e = b.h * 60 + b.m;
      for (let guard = 0; guard < 2000; guard++) {
        const d = new Date(next);
        const mins = d.getHours() * 60 + d.getMinutes();
        if (s <= e ? mins >= s && mins <= e : mins >= s || mins <= e) break;
        next += every;
      }
    }
  } else if (rep.type === 'monthly') {
    const d = new Date(from);
    const want = Math.min(31, Math.max(1, rep.day || 1));
    for (let i = 0; i < 60; i++) {
      // day 31 in a 30-day month means the last day of it, never the 1st of the next
      const c = new Date(d.getFullYear(), d.getMonth() + i, Math.min(want, daysInMonth(d.getFullYear(), d.getMonth() + i)));
      const t = atTime(c.getTime(), r.time);
      if (t > from) { next = t; break; }
    }
  } else if (rep.type === 'yearly') {
    const d = new Date(from);
    const m = Math.min(12, Math.max(1, rep.month || 1)) - 1;
    for (let i = 0; i < 3; i++) {
      const y = d.getFullYear() + i;
      // 29 February lands on the 28th in a common year
      const c = new Date(y, m, Math.min(rep.day || 1, daysInMonth(y, m)));
      const t = atTime(c.getTime(), r.time);
      if (t > from) { next = t; break; }
    }
  } else {
    const days =
      rep.type === 'weekdays' ? [1, 2, 3, 4, 5]
      : rep.type === 'weekly' ? (rep.days && rep.days.length ? rep.days : [new Date(from).getDay()])
      : [0, 1, 2, 3, 4, 5, 6];
    for (let i = 0; i <= 370; i++) {
      const t = atTime(from + i * DAY, r.time);
      if (t > from && days.includes(new Date(t).getDay())) { next = t; break; }
    }
  }

  if (next && next > until) return null;
  if (next && rep.skipDates?.length && rep.skipDates.includes(isoDate(next))) {
    return computeNext(r, next + 1000);
  }
  return next;
}

// A one-off whose time has already gone should roll to tomorrow rather than
// expire — an alarm set for 07:00 at 08:00 means tomorrow morning, not never.
// Returns the date to move it to, or null if it should stay where it is.
function rollForward(r, from) {
  if (r.repeat?.type !== 'once' || computeNext(r, from) != null) return null;
  const date = isoDate(from + DAY);
  return computeNext({ ...r, date }, from) != null ? date : null; // an end date still wins
}

function inWindow(dnd, now = new Date()) {
  if (!dnd?.enabled) return false;
  const mins = now.getHours() * 60 + now.getMinutes();
  const a = hm(dnd.from), b = hm(dnd.to);
  const s = a.h * 60 + a.m, e = b.h * 60 + b.m;
  return s <= e ? mins >= s && mins < e : mins >= s || mins < e;
}

module.exports = { computeNext, rollForward, atTime, hm, isoDate, inWindow, MIN, DAY };
