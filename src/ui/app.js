'use strict';

let S = null;                 // full state from the main process
let view = 'reminders';
let filter = { text: '', category: 'all' };
// `api` is the contextBridge global — do not redeclare it here, that throws.

/* ------------------------------------------------------------- utilities */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uid = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAYNAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// whole words only — a prefix match reads "sunbathe" as Sunday and "monitor" as Monday
const DAYWORDS = [
  ['sun', 'sunday'], ['mon', 'monday'], ['tue', 'tues', 'tuesday'], ['wed', 'weds', 'wednesday'],
  ['thu', 'thur', 'thurs', 'thursday'], ['fri', 'friday'], ['sat', 'saturday'],
];
// local calendar date — toISOString() gives the UTC day, which is off by one at night
const isoDate = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2400);
}

function fmtTime(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  if (S?.settings.clock24h) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}<span class="ap">${h < 12 ? 'AM' : 'PM'}</span>`;
}

function fmtClock(d) {
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: !S?.settings.clock24h });
}

function fmtGap(ms) {
  if (ms < 0) return 'now';
  const m = Math.round(ms / 60000);
  if (m < 1) return 'in less than a minute';
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60), rm = m % 60;
  if (h < 24) return `in ${h} h${rm ? ` ${rm} min` : ''}`;
  const d = Math.floor(h / 24);
  return `in ${d} day${d > 1 ? 's' : ''} ${h % 24} h`;
}

function repeatLabel(r) {
  const rep = r.repeat || { type: 'once' };
  switch (rep.type) {
    case 'daily': return 'Every day';
    case 'weekdays': return 'Mon to Fri';
    case 'weekly': return (rep.days || []).map((d) => DAYNAMES[d]).join(', ') || 'Weekly';
    case 'interval': return `Every ${rep.every} min${rep.window ? ` · ${rep.window.from}-${rep.window.to}` : ''}`;
    case 'monthly': return `Day ${rep.day} of every month`;
    case 'yearly': return `${rep.day}/${rep.month} yearly`;
    default: return r.date ? new Date(r.date + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : 'Once';
  }
}

// built-in categories plus whatever the user has added, saved in settings
const allCats = () => [...window.Templates.categories, ...(S?.settings.customCategories || [])];
const cat = (id) => allCats().find((c) => c.id === id) || window.Templates.categories[0];

/* -------------------------------------------------------------- app shell */

let shownIoError = null;
async function refresh() {
  S = await api.getState();
  document.documentElement.dataset.theme = S.settings.theme === 'system'
    ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
    : S.settings.theme;
  document.documentElement.dataset.anim = S.settings.animations === false ? 'off' : 'on';
  document.documentElement.style.setProperty('--accent', S.settings.accent);
  // a data file that cannot be read or written is not something to find out later
  if (S.ioError && S.ioError !== shownIoError) toast(S.ioError);
  shownIoError = S.ioError;
  render();
}

function render() {
  ({ reminders: renderReminders, timer: renderTimer, stopwatch: renderStopwatch, history: renderHistory, settings: renderSettings })[view]();
}

function go(v) {
  view = v;
  $$('.view').forEach((s) => s.classList.toggle('active', s.id === 'view-' + v));
  $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  $('#fab').classList.toggle('hidden', v !== 'reminders');
  $('#main').scrollTop = 0;
  render();
}

$('#nav').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]');
  if (b) go(b.dataset.view);
});
$('#fab').onclick = () => openEditor(null);
$('#win-min').onclick = () => api.win('minimise');
$('#win-close').onclick = () => api.win('close');
$('#main').addEventListener('scroll', (e) => e.target.classList.toggle('scrolled', e.target.scrollTop > 12));

api.onStateChanged(() => refresh());
api.onNav((v) => {
  if (v === 'quickadd') { go('reminders'); setTimeout(() => $('#quickadd')?.focus(), 60); }
  else go(v);
});

/* ---------------------------------------------------------- reminders view */

function renderReminders() {
  const now = Date.now();
  const list = S.reminders
    .filter((r) => filter.category === 'all' || (r.category || 'general') === filter.category)
    .filter((r) => !filter.text || `${r.title} ${r.note || ''}`.toLowerCase().includes(filter.text.toLowerCase()))
    .sort((a, b) => (a.nextFire || Infinity) - (b.nextFire || Infinity) || a.time.localeCompare(b.time));

  const next = S.reminders.filter((r) => r.enabled && r.nextFire).sort((a, b) => a.nextFire - b.nextFire)[0];
  const active = S.reminders.filter((r) => r.enabled).length;
  const paused = S.pausedUntil > now;

  $('#view-reminders').innerHTML = `
    <div class="bigtitle" style="display:flex;align-items:center;justify-content:space-between">
      <span>Reminders</span>
      <button id="listmenu" style="font-size:22px;color:var(--text-2);padding:0 8px">&#8943;</button>
    </div>
    <div class="sub">${active} active · ${S.reminders.length} total</div>

    ${paused ? `<div class="paused">&#9208; Alerts paused until ${fmtClock(new Date(S.pausedUntil))}
      <button id="resume">Resume now</button></div>` : ''}

    ${next ? `<div class="nextup">
        <div class="k">Next reminder</div>
        <div class="v">${esc(next.title || 'Reminder')} · ${fmtTime(next.time)}</div>
        <div class="w">${fmtGap(next.nextFire - now)} · ${esc(repeatLabel(next))}</div>
      </div>` : ''}

    <div class="search">
      <span style="opacity:.5">&#9889;</span>
      <input id="quickadd" placeholder="Quick add: tomorrow 7:30 gym / in 20m tea / every weekday 9am standup" />
    </div>
    <div class="search">
      <span style="opacity:.5">&#128269;</span>
      <input id="searchbox" placeholder="Search reminders" value="${esc(filter.text)}" />
    </div>

    <div class="chiprow">
      <button class="chip ${filter.category === 'all' ? 'on' : ''}" data-cat="all">All</button>
      ${allCats().map((c) => `<button class="chip ${filter.category === c.id ? 'on' : ''}" data-cat="${esc(c.id)}">${esc(c.icon)} ${esc(c.name)}</button>`).join('')}
    </div>

    ${list.length ? `<div class="rlist">${list.map(rowHtml).join('')}</div>`
      : `<div class="empty"><div class="big">&#9200;</div><div>No reminders yet.</div>
         <div style="margin-top:8px;font-size:13px">Tap + or type in the quick-add box.</div></div>`}
    <div style="height:20px"></div>`;

  $('#resume') && ($('#resume').onclick = async () => { await api.pauseAlerts(0); refresh(); });
  $('#listmenu').onclick = (e) => listMenu(e);

  const qa = $('#quickadd');
  qa.onkeydown = (e) => {
    if (e.key !== 'Enter' || !qa.value.trim()) return;
    const r = parseQuick(qa.value.trim());
    api.saveReminder(r).then((saved) => {
      qa.value = '';
      toast(`${saved?.title || r.title} — ${fmtGap((saved?.nextFire || Date.now()) - Date.now())}`);
      refresh();
    });
  };

  const sb = $('#searchbox');
  sb.oninput = () => {
    filter.text = sb.value;
    renderReminders();
    const n = $('#searchbox');
    n.focus();
    n.setSelectionRange(n.value.length, n.value.length);
  };

  $$('.chip[data-cat]').forEach((c) => c.onclick = () => { filter.category = c.dataset.cat; renderReminders(); });

  $$('.row').forEach((el) => {
    const r = S.reminders.find((x) => x.id === el.dataset.id);
    el.onclick = (e) => {
      if (e.target.closest('.tgl')) return;
      openEditor(r);
    };
    el.querySelector('.tgl').onclick = async () => {
      await api.toggleReminder(r.id, !r.enabled);
      refresh();
    };
    el.oncontextmenu = (e) => { e.preventDefault(); rowMenu(e, r); };
  });
}

function rowHtml(r) {
  const c = cat(r.category);
  const rep = r.repeat || { type: 'once' };
  const days = rep.type === 'weekly' ? rep.days || [] : rep.type === 'weekdays' ? [1, 2, 3, 4, 5] : rep.type === 'daily' ? [0, 1, 2, 3, 4, 5, 6] : [];
  const kind = window.Templates.kind(r.alert?.kind);
  const ch = window.Templates.challenges.find((x) => x.id === (r.challenge?.type || 'none'));
  return `<div class="row ${r.enabled ? '' : 'off'}" data-id="${esc(r.id)}">
    <div class="accentbar" style="background:${esc(c.color)}"></div>
    <div class="left">
      <div class="time">${fmtTime(r.time)}</div>
      <div class="rtitle">${esc(c.icon)} ${esc(r.title || 'Reminder')}</div>
      <div class="rmeta">
        <span>${esc(repeatLabel(r))}</span>
        <span class="badge">${kind.icon} ${kind.name}</span>
        ${ch && ch.id !== 'none' ? `<span class="badge">${ch.icon} ${ch.name}</span>` : ''}
        ${r.preAlerts?.length ? `<span class="badge">&#9201; ${r.preAlerts.join(', ')}m early</span>` : ''}
      </div>
      ${days.length ? `<div class="days">${DAYS.map((d, i) => `<b class="${days.includes(i) ? 'on' : ''}">${d}</b>`).join('')}</div>` : ''}
    </div>
    <div class="tgl ${r.enabled ? 'on' : ''}"></div>
  </div>`;
}

function menuAt(e, items) {
  $('.menu')?.remove();
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.map((i) => (i === '-' ? '<hr/>' : `<button class="${i.danger ? 'danger' : ''}">${i.label}</button>`)).join('');
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(e.clientX, innerWidth - r.width - 10) + 'px';
  m.style.top = Math.min(e.clientY, innerHeight - r.height - 10) + 'px';
  const real = items.filter((x) => x !== '-');
  [...m.querySelectorAll('button')].forEach((b, i) => {
    b.onclick = () => { m.remove(); real[i].run(); };
  });
  setTimeout(() => addEventListener('click', () => m.remove(), { once: true }), 0);
}

function rowMenu(e, r) {
  menuAt(e, [
    { label: 'Edit', run: () => openEditor(r) },
    { label: 'Test alert now', run: () => api.testReminder(r) },
    { label: 'Duplicate', run: async () => { await api.saveReminder({ ...r, id: uid(), title: r.title + ' (copy)' }); refresh(); } },
    { label: r.enabled ? 'Turn off' : 'Turn on', run: async () => { await api.toggleReminder(r.id, !r.enabled); refresh(); } },
    { label: 'Skip next occurrence', run: async () => {
      if (!r.nextFire) return;
      const d = isoDate(r.nextFire);
      const rep = { ...(r.repeat || { type: 'once' }) };
      rep.skipDates = [...(rep.skipDates || []), d];
      await api.saveReminder({ ...r, repeat: rep });
      toast('Skipping ' + d);
      refresh();
    } },
    '-',
    { label: 'Delete', danger: true, run: async () => {
      if (S.settings.confirmDelete && !confirm(`Delete "${r.title}"?`)) return;
      await api.deleteReminder(r.id); toast('Deleted'); refresh();
    } },
  ]);
}

function listMenu(e) {
  menuAt(e, [
    { label: 'Turn all on', run: async () => { for (const r of S.reminders) await api.toggleReminder(r.id, true); refresh(); } },
    { label: 'Turn all off', run: async () => { for (const r of S.reminders) await api.toggleReminder(r.id, false); refresh(); } },
    '-',
    { label: 'Pause alerts for 1 hour', run: async () => { await api.pauseAlerts(60); toast('Paused for 1 hour'); refresh(); } },
    { label: 'Snooze anything ringing', run: () => api.snoozeAll(S.settings.defaultSnooze) },
    { label: 'Dismiss anything ringing', run: () => api.dismissAll() },
    '-',
    { label: 'Export backup...', run: exportBackup },
    { label: 'Import backup...', run: importBackup },
  ]);
}

/* Backup handlers return null when the dialog was cancelled, {path} on success
   and {error} when the file could not be read or written. */
async function exportBackup() {
  const res = await api.exportData();
  if (res?.error) return toast(res.error);
  if (res?.path) toast('Saved to ' + res.path);
}

async function importBackup() {
  const res = await api.importData();
  if (res?.error) return toast(res.error);
  if (res?.path) { toast('Imported'); refresh(); }
}

/* --------------------------------------------------- natural language add */

function parseQuick(text) {
  const r = newReminder();
  let s = ' ' + text.toLowerCase() + ' ';
  const now = new Date();
  let when = new Date(now);
  const eat = (m) => { s = s.replace(m, ' '); };

  // Recurrence first — otherwise "every 30 minutes" reads as a clock time.
  const iv = s.match(/\bevery (\d+)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/);
  const dayRe = (i) => new RegExp(`\\b(${DAYWORDS[i].join('|')})\\b`);
  const dayIdx = DAYWORDS.findIndex((_, i) => dayRe(i).test(s));
  if (iv) {
    r.repeat = { type: 'interval', every: /^h/.test(iv[2]) ? +iv[1] * 60 : +iv[1] };
    eat(iv[0]);
  } else if (/\bevery weekdays?\b|\bweekdays\b/.test(s)) {
    r.repeat = { type: 'weekdays' };
    eat(/every weekdays?|weekdays/);
  } else if (/\bevery day\b|\bdaily\b|\beveryday\b/.test(s)) {
    r.repeat = { type: 'daily' };
    eat(/every day|everyday|daily/);
  } else if (dayIdx >= 0 && /\bevery\b/.test(s)) {
    r.repeat = { type: 'weekly', days: [dayIdx] };
    eat('every');
  } else {
    r.repeat = { type: 'once' };
  }

  // "in 20m" / "in 2h" / "in 1h30"
  let matched = false;
  const rel = s.match(/\bin (\d+)\s*(h|hr|hour|hours)?\s*(\d+)?\s*(m|min|mins|minute|minutes)?/);
  if (rel) {
    const hours = rel[2] ? +rel[1] : 0;
    const mins = rel[2] ? +(rel[3] || 0) : +rel[1];
    when = new Date(now.getTime() + (hours * 60 + mins) * 60000);
    matched = true;
    eat(rel[0]);
  }

  // "tomorrow" and a weekday name each set the day themselves, so the roll-to-the-next-day
  // below must not also fire — that is how "tomorrow 7:30" became the day after tomorrow
  const hasDay = /\btomorrow\b/.test(s) || dayIdx >= 0;

  // explicit clock time: 7:30, 7pm, 19:30, "at 7", "tomorrow 6". A bare number with
  // nothing to mark it as a time is part of the text ("buy 2 pizzas"), not a time.
  if (!matched) {
    const t = s.match(/\b(at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
    if (t && (t[1] || t[3] || t[4] || hasDay) && +t[2] <= 24) {
      let h = +t[2] % 24;
      const m = Math.min(59, +(t[3] || 0));
      if (t[4] === 'pm' && h < 12) h += 12;
      if (t[4] === 'am' && h === 12) h = 0;
      // "at 7" in the evening means 19:00 — but only for a bare hour meant for today.
      // "7:30" and "tomorrow 6" are taken at face value.
      const bareHourToday = !t[3] && !hasDay;
      if (!t[4] && bareHourToday && h <= 12 && h < now.getHours()) h += 12;
      when.setHours(h, m, 0, 0);
      if (!hasDay && when <= now) when.setDate(when.getDate() + 1);
      matched = true;
      eat(t[0]);
    }
  }
  if (!matched) when = new Date(now.getTime() + 15 * 60000);

  if (/\btomorrow\b/.test(s)) { when.setDate(when.getDate() + 1); eat('tomorrow'); }
  if (dayIdx >= 0) {
    if (r.repeat.type === 'once') while (when.getDay() !== dayIdx || when <= now) when.setDate(when.getDate() + 1);
    eat(dayRe(dayIdx));
  }

  r.time = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
  if (r.repeat.type === 'once') r.date = isoDate(when);
  const title = s.replace(/\b(at|on|every|remind me to|remind me|to)\b/g, ' ').replace(/\s+/g, ' ').trim();
  r.title = title ? title[0].toUpperCase() + title.slice(1) : 'Reminder';
  return r;
}

function newReminder() {
  const d = new Date(Date.now() + 3600000);
  return {
    id: uid(),
    title: '',
    note: '',
    enabled: true,
    time: `${String(d.getHours()).padStart(2, '0')}:00`,
    date: isoDate(Date.now()),
    repeat: { type: 'once' },
    category: 'general',
    preAlerts: [],
    alert: window.Templates.apply('aurora', { title: '', message: '', duration: 0 }),
    challenge: { type: 'none', difficulty: 'medium' },
    snooze: { enabled: true, minutes: 5, max: 3 },
    createdAt: Date.now(),
  };
}

/* -------------------------------------------------------------- timer view */

let timerTick = null;
function renderTimer() {
  const list = S.timers || [];
  $('#view-timer').innerHTML = `
    <div class="bigtitle">Timer</div>
    <div class="timepick">
      <input id="th" type="number" min="0" max="99" value="0" /><span class="colon">:</span>
      <input id="tm" type="number" min="0" max="59" value="5" /><span class="colon">:</span>
      <input id="ts" type="number" min="0" max="59" value="0" />
    </div>
    <div class="chiprow" style="justify-content:center">
      ${[1, 3, 5, 10, 15, 25, 45, 60].map((m) => `<button class="chip" data-min="${m}">${m} min</button>`).join('')}
    </div>
    <div class="section">
      <div class="field"><label>Label</label><input id="tlabel" type="text" placeholder="Timer" style="max-width:200px" /></div>
      <div class="field"><label>Alert style<div class="desc">How this timer announces itself</div></label>
        <select id="tkind">${window.Templates.kinds.map((k) => `<option value="${k.id}" ${k.id === 'alarmclock' ? 'selected' : ''}>${k.icon} ${k.name}</option>`).join('')}</select>
      </div>
    </div>
    <div class="ctr"><button class="primary" id="tstart">Start</button></div>
    ${list.length ? `<div class="section"><h3>Running</h3>${list.map(timerRow).join('')}</div>` : ''}
    <div style="height:30px"></div>`;

  $$('.chip[data-min]').forEach((c) => c.onclick = () => {
    $('#th').value = Math.floor(c.dataset.min / 60);
    $('#tm').value = c.dataset.min % 60;
    $('#ts').value = 0;
  });

  $('#tstart').onclick = async () => {
    const secs = (+$('#th').value || 0) * 3600 + (+$('#tm').value || 0) * 60 + (+$('#ts').value || 0);
    if (secs <= 0) return toast('Set a duration first');
    const kind = $('#tkind').value;
    const label = $('#tlabel').value.trim() || 'Timer';
    const tpl = window.Templates.forKind(kind)[0];
    const alert = window.Templates.apply(tpl ? tpl.id : 'sunrise', {
      title: `${label} finished`,
      message: `${Math.round(secs / 60)} minute timer is up`,
      sound: { enabled: true, source: 'builtin:bell', loop: true },
      duration: 0,
    });
    alert.kind = kind;
    await api.setTimers([...(S.timers || []), {
      id: uid(), label, total: secs, endsAt: Date.now() + secs * 1000, running: true, alert,
    }]);
    refresh();
  };

  $$('[data-timer]').forEach((el) => {
    el.onclick = async () => {
      const id = el.dataset.timer, act = el.dataset.act;
      let next = [...S.timers];
      const t = next.find((x) => x.id === id);
      if (act === 'cancel') next = next.filter((x) => x.id !== id);
      else if (act === 'pause') { t.remaining = t.endsAt - Date.now(); t.running = false; }
      else if (act === 'resume') { t.endsAt = Date.now() + (t.remaining || 0); t.running = true; }
      // a paused timer counts down from `remaining`; endsAt is stale until it resumes
      else if (act === 'add') { t.total += 60; if (t.running) t.endsAt += 60000; else t.remaining = (t.remaining || 0) + 60000; }
      await api.setTimers(next);
      refresh();
    };
  });

  clearInterval(timerTick);
  if (list.length) timerTick = setInterval(paintTimers, 250);
  paintTimers();
}

function timerRow(t) {
  const id = esc(t.id);
  return `<div class="field col" data-id="${id}">
    <div style="display:flex;align-items:center;gap:12px">
      <div style="flex:1"><b>${esc(t.label)}</b><div class="desc" data-left="${id}"></div></div>
      <button class="chip" data-timer="${id}" data-act="add">+1 min</button>
      <button class="chip" data-timer="${id}" data-act="${t.running ? 'pause' : 'resume'}">${t.running ? 'Pause' : 'Resume'}</button>
      <button class="chip" data-timer="${id}" data-act="cancel">Cancel</button>
    </div>
    <div class="tprog" style="margin:0"><div data-bar="${id}"></div></div>
  </div>`;
}

function paintTimers() {
  for (const t of S?.timers || []) {
    const left = t.running ? t.endsAt - Date.now() : (t.remaining || 0);
    const secs = Math.max(0, Math.ceil(left / 1000));
    const node = document.querySelector(`[data-left="${t.id}"]`);
    if (node) node.textContent = `${String(Math.floor(secs / 3600)).padStart(2, '0')}:${String(Math.floor(secs / 60) % 60).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}${t.running ? '' : ' (paused)'}`;
    const bar = document.querySelector(`[data-bar="${t.id}"]`);
    if (bar) bar.style.width = Math.max(0, Math.min(100, (secs / t.total) * 100)) + '%';
  }
}

/* --------------------------------------------------------- stopwatch view */

const sw = { start: 0, elapsed: 0, running: false, laps: [], raf: null };
function renderStopwatch() {
  $('#view-stopwatch').innerHTML = `
    <div class="bigtitle">Stopwatch</div>
    <div class="bigclock" id="swtime">00:00.<span class="ms">00</span></div>
    <div class="ctr">
      <button id="swlap">Lap</button>
      <button class="primary" id="swtoggle">${sw.running ? 'Pause' : 'Start'}</button>
      <button id="swreset">Reset</button>
    </div>
    <div class="laps" id="swlaps"></div>`;

  $('#swtoggle').onclick = () => {
    if (sw.running) { sw.elapsed += Date.now() - sw.start; sw.running = false; }
    else { sw.start = Date.now(); sw.running = true; paintSw(); }
    $('#swtoggle').textContent = sw.running ? 'Pause' : 'Start';
  };
  $('#swlap').onclick = () => {
    if (!sw.running && !sw.elapsed) return;
    const total = swValue();
    const prev = sw.laps[0]?.total || 0;
    sw.laps.unshift({ n: sw.laps.length + 1, total, split: total - prev });
    paintLaps();
  };
  $('#swreset').onclick = () => {
    Object.assign(sw, { start: 0, elapsed: 0, running: false, laps: [] });
    $('#swtoggle').textContent = 'Start';
    paintLaps(); paintSw();
  };
  paintLaps(); paintSw();
}

const swValue = () => sw.elapsed + (sw.running ? Date.now() - sw.start : 0);
const swFmt = (ms) => {
  const cs = Math.floor(ms / 10) % 100, s = Math.floor(ms / 1000) % 60, m = Math.floor(ms / 60000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.<span class="ms">${String(cs).padStart(2, '0')}</span>`;
};

function paintSw() {
  const node = $('#swtime');
  if (!node) return;
  node.innerHTML = swFmt(swValue());
  // every re-render calls in here; drop the pending frame so only one loop survives
  cancelAnimationFrame(sw.raf);
  if (sw.running) sw.raf = requestAnimationFrame(paintSw);
}

function paintLaps() {
  const box = $('#swlaps');
  if (box) box.innerHTML = sw.laps.map((l) => `<div class="lap"><span class="n">Lap ${l.n}</span><span>${swFmt(l.split)}</span><span style="color:var(--text-2)">${swFmt(l.total)}</span></div>`).join('');
}

/* ----------------------------------------------------------- history view */

function renderHistory() {
  const today = isoDate(Date.now());
  const weekStart = isoDate(Date.now() - 7 * 864e5);
  const week = Object.entries(S.stats || {}).filter(([d]) => d > weekStart);
  const sum = (k) => week.reduce((a, [, v]) => a + (v[k] || 0), 0);
  const groups = {};
  for (const h of S.history || []) {
    const d = new Date(h.at).toDateString();
    (groups[d] = groups[d] || []).push(h);
  }
  const icons = { fired: '&#128276;', dismissed: '&#9989;', snoozed: '&#128164;', missed: '&#9888;', early: '&#9201;', expired: '&#8987;' };

  $('#view-history').innerHTML = `
    <div class="bigtitle">History</div>
    <div class="card">
      <div class="stats">
        <div class="stat"><b>${S.stats?.[today]?.fired || 0}</b><span>fired today</span></div>
        <div class="stat"><b>${sum('dismissed')}</b><span>done this week</span></div>
        <div class="stat"><b>${sum('snoozed')}</b><span>snoozed</span></div>
        <div class="stat"><b>${sum('missed')}</b><span>missed</span></div>
      </div>
    </div>
    ${Object.keys(groups).length ? Object.entries(groups).map(([day, items]) => `
      <div class="hgroup">${day === new Date().toDateString() ? 'Today' : day}</div>
      ${items.map((h) => `<div class="hitem">
        <div class="ic">${icons[h.action] || '&#8226;'}</div>
        <div class="t"><b>${esc(h.title || 'Reminder')}</b><span>${esc(h.action)}${h.minutes ? ` ${esc(h.minutes)} min` : ''}${h.note ? ` · ${esc(h.note)}` : ''}${h.kind ? ` · ${esc(h.kind)}` : ''}</span></div>
        <div class="when">${fmtClock(new Date(h.at))}</div>
      </div>`).join('')}`).join('')
      : '<div class="empty"><div class="big">&#128235;</div><div>Nothing has fired yet.</div></div>'}
    <div style="height:30px"></div>`;
}

/* ---------------------------------------------------------- settings view */

function settingRow(label, desc, control) {
  return `<div class="field"><label>${label}${desc ? `<div class="desc">${desc}</div>` : ''}</label>${control}</div>`;
}
const tglHtml = (key, on) => `<div class="tgl ${on ? 'on' : ''}" data-set="${key}"></div>`;

function renderSettings() {
  const s = S.settings;
  const sel = (key, opts, val) => `<select data-set="${key}">${opts.map((o) => `<option value="${o[0]}" ${o[0] === val ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>`;

  $('#view-settings').innerHTML = `
    <div class="bigtitle">Settings</div>

    <div class="section"><h3>Startup</h3>
      ${settingRow('Start with Windows', 'Adds Reminders to your login items', tglHtml('startOnStartup', s.startOnStartup))}
      ${settingRow('Start minimised', 'Launch straight to the tray, no window', tglHtml('startMinimised', s.startMinimised))}
      ${settingRow('Close button hides to tray', 'The scheduler keeps running in the background', tglHtml('closeToTray', s.closeToTray))}
      ${settingRow('Minimise to tray', '', tglHtml('minimiseToTray', s.minimiseToTray))}
    </div>

    <div class="section"><h3>Appearance</h3>
      ${settingRow('Theme', '', sel('theme', [['dark', 'Dark'], ['amoled', 'AMOLED black'], ['light', 'Light'], ['system', 'Match Windows']], s.theme))}
      ${settingRow('Accent colour', 'Used across the app and as the default alert accent', `<input type="color" data-set="accent" value="${esc(s.accent)}" />`)}
      ${settingRow('24-hour clock', '', tglHtml('clock24h', s.clock24h))}
      ${settingRow('Animations', '', tglHtml('animations', s.animations))}
    </div>

    <div class="section"><h3>Alerts</h3>
      ${settingRow('Default snooze', 'Minutes', `<input type="number" min="1" max="120" data-set="defaultSnooze" value="${s.defaultSnooze}" style="max-width:90px" />`)}
      ${settingRow('Snooze limit', 'How many times one alert may be snoozed', `<input type="number" min="0" max="20" data-set="maxSnooze" value="${s.maxSnooze}" style="max-width:90px" />`)}
      ${settingRow('Show alerts on', '', sel('alertDisplay', [['primary', 'Main display'], ['cursor', 'Display with the mouse'], ['all', 'Every display']], s.alertDisplay))}
      ${settingRow('Banner corner', '', sel('bannerCorner', [['top-right', 'Top right'], ['top-left', 'Top left'], ['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left']], s.bannerCorner))}
      ${settingRow('Master volume', `${Math.round(s.masterVolume * 100)}%`, `<input type="range" min="0" max="1" step="0.05" data-set="masterVolume" value="${s.masterVolume}" style="max-width:180px" />`)}
      ${settingRow('Fade sound in', 'Ringtones start quiet and build up', tglHtml('gradualVolume', s.gradualVolume))}
      ${settingRow('Catch up on missed alerts', 'Fire reminders missed while the app was closed, if they are newer than this many minutes (0 = never)', `<input type="number" min="0" max="1440" data-set="catchupMinutes" value="${s.catchupMinutes}" style="max-width:90px" />`)}
      ${settingRow('Confirm before deleting', '', tglHtml('confirmDelete', s.confirmDelete))}
      <div class="field"><label>Try a ringtone</label>
        <select id="sndtest">${window.Sounds.list.map((x) => `<option value="${x.id}">${x.name}</option>`).join('')}</select>
        <button class="chip" id="sndplay">Play</button><button class="chip" id="sndstop">Stop</button>
      </div>
    </div>

    <div class="section"><h3>Do not disturb</h3>
      ${settingRow('Enable quiet hours', '', `<div class="tgl ${s.dnd.enabled ? 'on' : ''}" data-dnd="enabled"></div>`)}
      <div class="field"><label>From</label><input type="time" data-dnd="from" value="${s.dnd.from}" style="max-width:130px" />
        <label style="flex:none">to</label><input type="time" data-dnd="to" value="${s.dnd.to}" style="max-width:130px" /></div>
      ${settingRow('During quiet hours', '', `<select data-dnd="mode">
        <option value="silent" ${s.dnd.mode === 'silent' ? 'selected' : ''}>Downgrade to a silent notification</option>
        <option value="suppress" ${s.dnd.mode === 'suppress' ? 'selected' : ''}>Skip entirely</option></select>`)}
      <div class="field"><label>Pause all alerts</label>
        ${[30, 60, 120].map((m) => `<button class="chip" data-pause="${m}">${m >= 60 ? m / 60 + 'h' : m + 'm'}</button>`).join('')}
        <button class="chip" data-pause="0">Off</button></div>
    </div>

    <div class="section"><h3>Global shortcuts</h3>
      ${['quickAdd', 'snoozeAll', 'dismissAll'].map((k) => `<div class="field">
        <label>${{ quickAdd: 'Quick add', snoozeAll: 'Snooze whatever is ringing', dismissAll: 'Dismiss whatever is ringing' }[k]}
          ${(S.hotkeyErrors || []).includes(k) ? '<div class="desc" style="color:#ff6b6b">Another app already has this shortcut</div>' : ''}</label>
        <input type="text" class="hotkey" data-hk="${k}" value="${s.hotkeys[k] || ''}" placeholder="Click and press keys" readonly style="max-width:220px;text-align:center" />
      </div>`).join('')}
    </div>

    <div class="section"><h3>Data</h3>
      <div class="field"><label>Backup</label><button class="chip" id="exp">Export...</button><button class="chip" id="imp">Import...</button></div>
      ${settingRow('Keep history for', 'Days', `<input type="number" min="1" max="365" data-set="keepHistoryDays" value="${s.keepHistoryDays}" style="max-width:90px" />`)}
      <div class="field"><label>Storage folder<div class="desc">${esc(S.dataPath)}</div></label><button class="chip" id="fold">Open</button></div>
    </div>

    <div class="section"><h3>About</h3>
      <div class="field"><label>Reminders ${S.version}<div class="desc">Local, offline, no accounts. Data lives in one JSON file.</div></label></div>
    </div>
    <div style="height:30px"></div>`;

  $$('[data-set]').forEach((n) => {
    if (n.classList.contains('tgl')) n.onclick = () => save({ [n.dataset.set]: !n.classList.contains('on') });
    else if (n.type === 'range') n.onchange = () => save({ [n.dataset.set]: +n.value });
    else n.onchange = () => save({ [n.dataset.set]: n.type === 'number' ? +n.value : n.value });
  });
  $$('[data-dnd]').forEach((n) => {
    const set = (v) => save({ dnd: { ...S.settings.dnd, [n.dataset.dnd]: v } });
    if (n.classList.contains('tgl')) n.onclick = () => set(!n.classList.contains('on'));
    else n.onchange = () => set(n.value);
  });
  $$('[data-pause]').forEach((b) => b.onclick = async () => {
    await api.pauseAlerts(+b.dataset.pause);
    toast(+b.dataset.pause ? `Paused for ${b.dataset.pause} min` : 'Alerts resumed');
  });
  $$('.hotkey').forEach((inp) => {
    inp.onkeydown = (e) => {
      e.preventDefault();
      const parts = [];
      if (e.ctrlKey) parts.push('Control');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      if (!['Control', 'Alt', 'Shift', 'Meta'].includes(k)) parts.push(k);
      if (parts.length < 2) return;
      inp.value = parts.join('+');
      save({ hotkeys: { ...S.settings.hotkeys, [inp.dataset.hk]: inp.value } });
    };
  });
  $('#sndplay').onclick = () => api.previewSound({ source: $('#sndtest').value, volume: 1 });
  $('#sndstop').onclick = () => api.stopSound();
  $('#exp').onclick = exportBackup;
  $('#imp').onclick = importBackup;
  $('#fold').onclick = () => api.openDataFolder();
}

async function save(patch) {
  await api.setSettings(patch);
  refresh();
}

/* ------------------------------------------------------------------- boot */

refresh();
// keep the "in 3 h 15 min" line honest, but never while the user is typing
setInterval(() => {
  const busy = document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName);
  if (view === 'reminders' && !busy && !document.querySelector('.sheet')) renderReminders();
}, 30000);
