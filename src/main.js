'use strict';
const {
  app, BrowserWindow, Tray, Menu, ipcMain, Notification, screen,
  dialog, globalShortcut, shell, nativeImage, powerMonitor,
} = require('electron');
const path = require('path');
const fs = require('fs');

const ICON = path.join(__dirname, '..', 'assets', 'icon.png');
const DATA_FILE = () => path.join(app.getPath('userData'), 'data.json');

/* ------------------------------------------------------------------ store */

const DEFAULT_SETTINGS = {
  startOnStartup: false,
  startMinimised: false,
  closeToTray: true,
  minimiseToTray: true,
  theme: 'dark', // dark | amoled | light | system
  accent: '#3e91f0',
  clock24h: false,
  defaultSnooze: 5,
  maxSnooze: 3,
  masterVolume: 0.8,
  gradualVolume: true,
  alertDisplay: 'primary', // primary | cursor | all
  bannerCorner: 'top-right',
  catchupMinutes: 60, // fire reminders missed while the app was closed, within this window
  dnd: { enabled: false, from: '23:00', to: '07:00', mode: 'silent' }, // silent | suppress
  hotkeys: {
    quickAdd: 'Control+Alt+R',
    snoozeAll: 'Control+Alt+S',
    dismissAll: 'Control+Alt+D',
  },
  confirmDelete: true,
  animations: true,
  keepHistoryDays: 30,
};

let db = { reminders: [], timers: [], history: [], settings: { ...DEFAULT_SETTINGS }, stats: {} };
let pausedUntil = 0;
let ioError = null; // the data file could not be read or written — surfaced in the UI
let loadFailed = false; // the file is there but unreadable — never write over it

// ids are interpolated into HTML attributes and CSS selectors in the renderer, so
// anything from a backup has to be boring before it gets that far
const safeId = (v, fallback) => (/^[\w-]{1,64}$/.test(v) ? v : fallback);

// The data file is hand-editable and backups come from anywhere. Guarantee the
// fields every screen indexes into, so one bad record cannot blank the app.
function saneReminder(r, i) {
  const o = r && typeof r === 'object' ? r : {};
  return {
    ...o,
    id: safeId(o.id, `i${Date.now().toString(36)}${i}`),
    title: String(o.title ?? 'Reminder'),
    time: /^\d{1,2}:\d{2}$/.test(o.time) ? o.time : '09:00',
    repeat: o.repeat && typeof o.repeat === 'object' ? o.repeat : { type: 'once' },
    enabled: !!o.enabled,
  };
}

function saneTimer(t, i) {
  const o = t && typeof t === 'object' ? t : {};
  return {
    ...o,
    id: safeId(o.id, `t${Date.now().toString(36)}${i}`),
    label: String(o.label ?? 'Timer'),
    total: Number(o.total) || 0,
    endsAt: Number(o.endsAt) || 0,
    running: !!o.running,
  };
}

const saneSettings = (s) => ({
  ...DEFAULT_SETTINGS,
  ...(s || {}),
  dnd: { ...DEFAULT_SETTINGS.dnd, ...(s?.dnd || {}) },
  hotkeys: { ...DEFAULT_SETTINGS.hotkeys, ...(s?.hotkeys || {}) },
});

function load() {
  let text;
  try {
    text = fs.readFileSync(DATA_FILE(), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return; // genuine first run
    // the file is there and we could not read it (locked, permissions, sharing
    // violation). Starting fresh would let save() destroy it 400 ms later.
    loadFailed = true;
    ioError = `Your data file could not be read (${e.code}). Nothing will be saved over it — close whatever is holding it and restart.`;
    console.error('load failed', e);
    return;
  }
  let raw;
  try {
    raw = JSON.parse(text);
    if (!raw || typeof raw !== 'object') throw new Error('not an object');
  } catch (e) {
    // never overwrite a file we could not understand — keep it and start fresh
    const kept = DATA_FILE() + '.bak';
    try { fs.renameSync(DATA_FILE(), kept); } catch {}
    ioError = `Your data file could not be read. It has been kept as ${path.basename(kept)} and a new one started.`;
    console.error('load failed', e);
    return;
  }
  db = {
    reminders: (Array.isArray(raw.reminders) ? raw.reminders : []).map(saneReminder),
    timers: (Array.isArray(raw.timers) ? raw.timers : []).map(saneTimer),
    history: Array.isArray(raw.history) ? raw.history : [],
    stats: raw.stats && typeof raw.stats === 'object' ? raw.stats : {},
    settings: saneSettings(raw.settings),
  };
}

let saveTimer = null;
function save(immediate) {
  if (loadFailed) return; // we could not read it, so we have nothing worth writing
  clearTimeout(saveTimer);
  const write = () => {
    const file = DATA_FILE();
    const tmp = file + '.tmp';
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      // write then rename: a crash mid-write costs the temp file, not your data
      fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
      fs.renameSync(tmp, file);
      if (ioError) { ioError = null; broadcast(); }
    } catch (e) {
      console.error('save failed', e);
      const msg = `Could not save your data: ${e.message}`;
      if (ioError !== msg) { ioError = msg; broadcast(); }
    }
  };
  if (immediate) write();
  else saveTimer = setTimeout(write, 400);
}

function broadcast() {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('state:changed');
  }
}

/* ------------------------------------------------------------- scheduling */

const { computeNext, rollForward, isoDate, inWindow, MIN, DAY } = require('./shared/schedule');

function reschedule(r, from) {
  r.nextFire = r.enabled ? computeNext(r, from || Date.now()) : null;
  if (r.enabled && !r.nextFire && (r.repeat?.type === 'once')) r.enabled = false;
  r.firedPre = [];
  return r;
}

// Saving or switching on a reminder, as opposed to one firing: a one-off whose
// time has gone moves to tomorrow. reschedule() alone would switch it off, so the
// roll has to happen first.
function rescheduleOrRoll(r) {
  const now = Date.now();
  const rolled = r.enabled && rollForward(r, now);
  if (rolled) r.date = rolled;
  return reschedule(r, now);
}

const inDnd = () => inWindow(db.settings.dnd);

function logHistory(entry) {
  db.history.unshift({ at: Date.now(), ...entry });
  const cutoff = Date.now() - (db.settings.keepHistoryDays || 30) * DAY;
  db.history = db.history.filter((h) => h.at >= cutoff).slice(0, 2000);
  // stats are keyed YYYY-MM-DD, so the same cutoff prunes them by string compare
  const oldest = isoDate(cutoff);
  for (const k of Object.keys(db.stats)) if (k < oldest) delete db.stats[k];
  const key = isoDate(Date.now());
  db.stats[key] = db.stats[key] || { fired: 0, dismissed: 0, snoozed: 0, missed: 0 };
  if (db.stats[key][entry.action] !== undefined) db.stats[key][entry.action]++;
}

let tickHandle = null;
function tick() {
  const now = Date.now();
  let dirty = false;

  for (const r of db.reminders) {
    if (!r.enabled) continue;
    if (r.nextFire == null) { reschedule(r, now); dirty = true; if (r.nextFire == null) continue; }

    // early warnings ("in 10 minutes…") — a stalled tick must not lose one, so
    // this is a grace period rather than a single-tick window
    for (const off of r.preAlerts || []) {
      const at = r.nextFire - off * MIN;
      const key = `${r.nextFire}:${off}`;
      r.firedPre = r.firedPre || [];
      if (now >= at && now - at < 15000 && !r.firedPre.includes(key)) {
        r.firedPre.push(key);
        dirty = true;
        if (pausedUntil <= now) preAlert(r, off);
      }
    }

    if (now >= r.nextFire) {
      const late = now - r.nextFire;
      const catchup = (db.settings.catchupMinutes || 0) * MIN;
      const missed = late > Math.max(catchup, 5000);
      const due = r.nextFire;
      reschedule(r, now);
      dirty = true;
      if (missed) {
        logHistory({ id: r.id, title: r.title, action: 'missed', due });
      } else if (pausedUntil > now) {
        logHistory({ id: r.id, title: r.title, action: 'missed', due, note: 'alerts paused' });
      } else {
        fireReminder(r, { due, late });
      }
    }
  }

  const rang = db.timers.filter((t) => t.running && now >= t.endsAt);
  if (rang.length) {
    db.timers = db.timers.filter((t) => !rang.includes(t));
    // a timer that ran out while the app was shut gets the same catch-up window
    // as a reminder — nobody wants last week's pasta timer at launch
    const catchup = Math.max((db.settings.catchupMinutes || 0) * MIN, 5000);
    for (const t of rang) {
      if (now - t.endsAt > catchup) logHistory({ id: t.id, title: t.label || 'Timer', action: 'missed', kind: 'timer' });
      else fireTimer(t);
    }
    dirty = true;
  }

  if (dirty) { save(); broadcast(); }
  updateTrayTooltip();
}

/* ----------------------------------------------------------- alert output */

const alertPayloads = new Map(); // webContents.id -> payload
const openAlerts = new Map(); // alertId -> { windows:[], reminder, timeouts:[] }
let alertSeq = 0;

function displaysFor(mode) {
  const all = screen.getAllDisplays();
  if (mode === 'all') return all;
  if (mode === 'cursor') return [screen.getDisplayNearestPoint(screen.getCursorScreenPoint())];
  return [screen.getPrimaryDisplay()];
}

// A ticker window is 72px tall and never takes focus; a banner leaves on its own
// timer; the rest have no window at all. None of them can put a challenge on screen,
// so one must never be attached — it would gate a dismissal nothing can satisfy.
const NO_CHALLENGE = ['ticker', 'banner', 'flash', 'notification', 'tray', 'sound', 'speech'];

function geometryFor(kind, display) {
  const wa = display.workArea;
  const b = display.bounds;
  const corner = db.settings.bannerCorner || 'top-right';
  switch (kind) {
    case 'banner': {
      const w = 440, h = 168, pad = 18;
      const x = corner.includes('left') ? wa.x + pad : wa.x + wa.width - w - pad;
      const y = corner.includes('bottom') ? wa.y + wa.height - h - pad : wa.y + pad;
      return { x, y, width: w, height: h };
    }
    case 'ticker':
      return { x: b.x, y: b.y, width: b.width, height: 72 };
    case 'sticky':
      return { x: wa.x + wa.width - 400, y: wa.y + 90, width: 360, height: 320 };
    case 'card':
      return {
        x: Math.round(wa.x + (wa.width - 620) / 2),
        y: Math.round(wa.y + (wa.height - 460) / 2),
        width: 620, height: 460,
      };
    default:
      return { x: b.x, y: b.y, width: b.width, height: b.height };
  }
}

function createAlertWindow(kind, display, payload) {
  const geo = geometryFor(kind, display);
  const clickThrough = kind === 'flash';
  const win = new BrowserWindow({
    ...geo,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: kind === 'sticky',
    movable: kind === 'sticky' || kind === 'card',
    minimizable: false,
    maximizable: false,
    closable: true,
    skipTaskbar: kind !== 'sticky',
    alwaysOnTop: true,
    focusable: !clickThrough && kind !== 'ticker',
    show: false,
    hasShadow: false,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  if (clickThrough) win.setIgnoreMouseEvents(true);
  win.removeMenu();

  const wcId = win.webContents.id; // webContents is gone by 'closed'
  alertPayloads.set(wcId, payload);
  win.loadFile(path.join(__dirname, 'alert', 'alert.html'));
  win.once('ready-to-show', () => {
    win.show();
    if (!clickThrough && payload.stealFocus !== false && kind !== 'ticker' && kind !== 'banner') {
      win.focus();
    }
  });

  // a locked alert cannot be closed until its challenge is solved — but it must
  // never block the app from quitting, or Task Manager becomes the only way out
  win.on('close', (e) => {
    const rec = openAlerts.get(payload.alertId);
    if (rec && rec.locked && !rec.releasing && !app.isQuitting) e.preventDefault();
  });
  win.on('closed', () => alertPayloads.delete(wcId));
  return win;
}

let workerWin = null;
function worker() {
  if (workerWin && !workerWin.isDestroyed()) return workerWin;
  workerWin = new BrowserWindow({
    show: false,
    width: 200, height: 120,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  workerWin.loadFile(path.join(__dirname, 'alert', 'worker.html'));
  return workerWin;
}

function playViaWorker(msg) {
  const w = worker();
  const send = () => w.webContents.send('worker:play', msg);
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', send);
  else send();
}

function buildPayload(r, extra = {}) {
  const a = r.alert || {};
  const max = r.snooze?.max ?? db.settings.maxSnooze;
  return {
    ...a, // carry every custom field the editor wrote (repeatCount, tag, flashes, icon…)
    alertId: `a${++alertSeq}`,
    reminderId: r.id,
    kind: a.kind || 'card',
    template: a.template || 'aurora',
    title: a.title || r.title || 'Reminder',
    message: a.message ?? r.note ?? '',
    media: a.media || null,
    mediaType: a.mediaType || null,
    mediaFit: a.mediaFit || 'cover',
    accent: a.accent || db.settings.accent,
    background: a.background || null,
    textColor: a.textColor || null,
    font: a.font || null,
    fontSize: a.fontSize || 1,
    // Settings → Animations off means no entrance and no particles, anywhere
    animation: db.settings.animations === false ? 'none' : (a.animation || 'fade'),
    effect: db.settings.animations === false ? 'none' : (a.effect || null),
    blur: a.blur ?? true,
    dim: a.dim ?? 0.55,
    sound: {
      enabled: a.sound?.enabled ?? true,
      source: a.sound?.source || 'builtin:chime',
      volume: (a.sound?.volume ?? 1) * (db.settings.masterVolume ?? 1),
      loop: a.sound?.loop ?? false,
      gradual: a.sound?.gradual ?? db.settings.gradualVolume,
    },
    tts: a.tts?.enabled ? { ...a.tts } : null,
    duration: a.duration ?? 0,
    challenge: r.challenge && r.challenge.type !== 'none' && !NO_CHALLENGE.includes(a.kind || 'card')
      ? r.challenge : null,
    snooze: {
      enabled: r.snooze?.enabled ?? true,
      minutes: r.snooze?.minutes ?? db.settings.defaultSnooze,
      left: max === 0 ? 999 : max, // 0 in the editor means unlimited
    },
    clock24h: db.settings.clock24h,
    stealFocus: a.stealFocus,
    checklist: a.checklist || null,
    ...extra,
  };
}

function fireReminder(r, ctx = {}) {
  const payload = buildPayload(r, ctx);
  // a test alert is not a real fire — keep it out of history and the weekly stats
  if (!ctx.preview) logHistory({ id: r.id, title: payload.title, action: 'fired', kind: payload.kind });
  dispatch(payload, r);
}

function preAlert(r, minutes) {
  const p = buildPayload(r, {
    kind: 'banner',
    title: `In ${minutes} min · ${r.title || 'Reminder'}`,
    message: r.note || '',
    duration: 8,
    challenge: null,
    snooze: { enabled: false },
    sound: { enabled: true, source: 'builtin:tick', volume: 0.4 * (db.settings.masterVolume ?? 1) },
  });
  // logged as its own action so early warnings do not count as fires in the stats
  logHistory({ id: r.id, title: r.title || 'Reminder', action: 'early', note: `${minutes} min before` });
  dispatch(p, r);
}

function fireTimer(t) {
  const p = {
    ...buildPayload({
      id: t.id, title: t.label || 'Timer finished', note: '',
      alert: t.alert || { kind: 'alarmclock', template: 'sunrise', sound: { enabled: true, source: 'builtin:bell', loop: true } },
      snooze: { enabled: false },
    }),
    isTimer: true,
  };
  logHistory({ id: t.id, title: p.title, action: 'fired', kind: 'timer' });
  dispatch(p, null);
}

// An alert with no window of its own still has to stay in openAlerts while there
// is a looping sound to stop or an escalation due — otherwise "dismiss all"
// cannot reach it and it can never escalate.
function retire(rec) {
  const p = rec.payload;
  const ringing = rec.usesWorker && (p.sound?.loop || (p.tts?.repeat ?? 1) > 1);
  const esc = rec.reminder?.alert?.escalate;
  if (!ringing && !(esc && esc.after > 0)) openAlerts.delete(p.alertId);
}

function dispatch(payload, reminder) {
  const silent = inDnd() && !(reminder && reminder.ignoreDnd);
  if (silent && db.settings.dnd.mode === 'suppress') {
    logHistory({ id: payload.reminderId, title: payload.title, action: 'missed', note: 'do not disturb' });
    return;
  }
  if (silent) {
    payload = { ...payload, kind: 'notification', sound: { ...payload.sound, enabled: false }, tts: null };
  }

  const rec = { windows: [], timeouts: [], locked: !!payload.challenge, payload, reminder };
  openAlerts.set(payload.alertId, rec);

  const id = payload.alertId;
  if (payload.kind === 'notification') {
    showToast(payload, rec);
  } else if (payload.kind === 'tray') {
    if (tray) tray.displayBalloon({ icon: ICON, title: payload.title, content: payload.message || '' });
    if (payload.sound?.enabled) { rec.usesWorker = true; playViaWorker({ id, sound: payload.sound }); }
    retire(rec);
  } else if (payload.kind === 'sound' || payload.kind === 'speech') {
    rec.usesWorker = true;
    // "sound only" means only the sound — the spoken fallback belongs to 'speech'
    playViaWorker({
      id,
      sound: payload.kind === 'sound' ? payload.sound : null,
      tts: payload.kind === 'speech' ? (payload.tts || { text: `${payload.title}. ${payload.message}` }) : payload.tts,
    });
    retire(rec);
  } else {
    const kind = payload.kind;
    const mode = kind === 'takeover' ? 'all' : db.settings.alertDisplay;
    for (const d of displaysFor(mode)) rec.windows.push(createAlertWindow(kind, d, payload));
  }

  // escalation: not dealt with in time -> come back louder. It goes back through
  // dispatch() so the loud version obeys the same rules as any other alert —
  // windowless kinds stay windowless, quiet hours still apply, it lands in history.
  // A test alert must not escalate, and an escalation must not escalate again.
  const esc = reminder?.alert?.escalate;
  if (esc && esc.after > 0 && !payload.escalated && !payload.preview) {
    rec.timeouts.push(setTimeout(() => {
      if (!openAlerts.has(payload.alertId)) return;
      closeAlert(payload.alertId, true);
      dispatch({
        ...payload, alertId: `a${++alertSeq}`,
        kind: esc.to || 'takeover',
        sound: { ...payload.sound, enabled: true, loop: true },
        escalated: true,
      }, reminder);
    }, esc.after * 1000));
  }

  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('alert:fired', payload);
}

function showToast(payload, rec) {
  const rep = payload.repeatCount ?? payload.notifyRepeat ?? 0;
  const gap = (payload.notifyEvery ?? 60) * 1000;
  let shown = 0;
  const push = () => {
    const n = new Notification({
      title: payload.title,
      body: payload.message || '',
      icon: ICON,
      silent: !payload.sound?.enabled,
      urgency: 'critical',
      timeoutType: payload.sticky ? 'never' : 'default',
      actions: [],
    });
    n.on('click', () => {
      showMain();
      closeAlert(payload.alertId, true);
    });
    n.show();
    const id = payload.alertId;
    if (payload.sound?.enabled) { rec.usesWorker = true; playViaWorker({ id, sound: payload.sound }); }
    if (payload.tts) { rec.usesWorker = true; playViaWorker({ id, tts: payload.tts }); }
    shown++;
    if (shown <= rep) rec.timeouts.push(setTimeout(push, gap));
    else retire(rec);
  };
  push();
}

function snoozeAllOpen(minutes) {
  for (const id of [...openAlerts.keys()]) {
    const rec = openAlerts.get(id);
    if (!rec) continue;
    const sn = rec.payload.snooze || {};
    // snooze-all still respects "no snoozing" and the snooze limit
    if (sn.enabled === false || (sn.left ?? 1) <= 0) continue;
    logHistory({ id: rec.payload.reminderId, title: rec.payload.title, action: 'snoozed', minutes });
    closeAlert(id, true);
    const p = { ...rec.payload, alertId: `a${++alertSeq}`, snooze: { ...sn, left: Math.max(0, (sn.left ?? 1) - 1) } };
    setTimeout(() => {
      // the reminder may have been deleted while it was snoozing — same rule as alert:action
      const target = db.reminders.find((x) => x.id === p.reminderId);
      if (target || p.isTimer) dispatch(p, target || null);
    }, minutes * MIN);
  }
  save();
}

function closeAlert(id, force) {
  const rec = openAlerts.get(id);
  if (!rec) return;
  if (force) rec.releasing = true;
  rec.timeouts.forEach(clearTimeout);
  for (const w of rec.windows) if (!w.isDestroyed()) { rec.releasing = true; w.close(); }
  // windowless alerts (sound only, speak aloud, tray, toast) ring in the worker —
  // stop this one's sound, not everything that happens to be playing
  if (rec.usesWorker) playViaWorker({ stop: true, id });
  openAlerts.delete(id);
}

const dismissAllOpen = () => {
  for (const id of [...openAlerts.keys()]) {
    const rec = openAlerts.get(id);
    if (rec) logHistory({ id: rec.payload.reminderId, title: rec.payload.title, action: 'dismissed' });
    closeAlert(id, true);
  }
  save();
};

/* ------------------------------------------------------------------ hooks */

ipcMain.handle('alert:payload', (e) => alertPayloads.get(e.sender.id) || null);

ipcMain.handle('alert:action', (e, { alertId, action, value }) => {
  // Once an alert is closed its record is gone. Anything arriving after that is a
  // repeat — a second click, or the copy of this alert on another display timing
  // out — and acting on it would double-log and double-snooze.
  const rec = openAlerts.get(alertId);
  if (!rec) return;
  const payload = rec.payload;
  const r = db.reminders.find((x) => x.id === payload.reminderId);

  if (action === 'unlock') { rec.locked = false; return; }

  if (action === 'snooze') {
    const mins = value || db.settings.defaultSnooze;
    logHistory({ id: payload.reminderId, title: payload.title, action: 'snoozed', minutes: mins });
    closeAlert(alertId, true);
    setTimeout(() => {
      const target = db.reminders.find((x) => x.id === payload.reminderId);
      const p = { ...payload, alertId: `a${++alertSeq}`, snooze: { ...payload.snooze, left: Math.max(0, (payload.snooze.left ?? 1) - 1) } };
      if (target || payload.isTimer) dispatch(p, target || null);
    }, mins * MIN);
  } else if (action === 'expire') {
    // it timed out on its own — not something the user did, so it is not a dismissal
    logHistory({ id: payload.reminderId, title: payload.title, action: 'expired' });
    closeAlert(alertId, true);
  } else if (action === 'done') {
    logHistory({ id: payload.reminderId, title: payload.title, action: 'dismissed', completed: true });
    if (r) { r.fireCount = (r.fireCount || 0) + 1; r.lastDone = Date.now(); if (r.oneShotDone) { r.enabled = false; r.nextFire = null; } }
    closeAlert(alertId, true);
  } else if (action === 'dismiss') {
    logHistory({ id: payload.reminderId, title: payload.title, action: 'dismissed' });
    closeAlert(alertId, true);
  } else if (action === 'open-app') {
    showMain();
    closeAlert(alertId, true);
  }
  save(); broadcast();
});

ipcMain.handle('state:get', () => ({
  reminders: db.reminders, timers: db.timers, history: db.history,
  settings: db.settings, stats: db.stats, pausedUntil,
  version: app.getVersion(), dataPath: DATA_FILE(),
  ioError, hotkeyErrors,
}));

ipcMain.handle('reminder:save', (e, r) => {
  const idx = db.reminders.findIndex((x) => x.id === r.id);
  rescheduleOrRoll(r);
  if (idx >= 0) db.reminders[idx] = r; else db.reminders.push(r);
  save(); broadcast();
  return r;
});

ipcMain.handle('reminder:delete', (e, id) => {
  db.reminders = db.reminders.filter((x) => x.id !== id);
  save(); broadcast();
});

ipcMain.handle('reminder:toggle', (e, { id, on }) => {
  const r = db.reminders.find((x) => x.id === id);
  if (!r) return;
  r.enabled = on;
  rescheduleOrRoll(r);
  save(); broadcast();
});

ipcMain.handle('reminder:test', (e, reminder) => {
  fireReminder({ ...reminder, id: reminder.id || 'preview' }, { preview: true });
});

ipcMain.handle('settings:set', (e, patch) => {
  db.settings = { ...db.settings, ...patch };
  if ('startOnStartup' in patch) applyStartup();
  registerHotkeys();
  save(); broadcast();
  return db.settings;
});

ipcMain.handle('timer:set', (e, list) => {
  db.timers = list;
  save(); broadcast();
});

ipcMain.handle('app:pause', (e, minutes) => {
  pausedUntil = minutes ? Date.now() + minutes * MIN : 0;
  broadcast();
  return pausedUntil;
});

ipcMain.handle('app:snoozeAll', (e, minutes) => snoozeAllOpen(minutes || db.settings.defaultSnooze));

ipcMain.handle('app:dismissAll', () => dismissAllOpen());

ipcMain.handle('dialog:pickFile', async (e, kind) => {
  const filters = {
    media: [{ name: 'Media', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'mp4', 'webm', 'mkv', 'avif'] }],
    audio: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'] }],
    any: [{ name: 'All files', extensions: ['*'] }],
  }[kind || 'media'];
  const res = await dialog.showOpenDialog({ properties: ['openFile'], filters });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle('data:export', async () => {
  const res = await dialog.showSaveDialog({ defaultPath: 'reminders-backup.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (res.canceled) return null;
  try {
    fs.writeFileSync(res.filePath, JSON.stringify(db, null, 2));
  } catch (e) {
    return { error: `Could not write the backup: ${e.message}` };
  }
  return { path: res.filePath };
});

ipcMain.handle('data:import', async () => {
  const res = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (res.canceled) return null;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.reminders)) throw new Error('no reminders in it');
  } catch (e) {
    return { error: `That is not a Reminders backup (${e.message}).` };
  }
  db.reminders = raw.reminders.map(saneReminder);
  if (Array.isArray(raw.timers)) db.timers = raw.timers.map(saneTimer);
  if (Array.isArray(raw.history)) db.history = raw.history;
  if (raw.stats && typeof raw.stats === 'object') db.stats = raw.stats;
  db.settings = saneSettings({ ...db.settings, ...(raw.settings || {}) });
  db.reminders.forEach((r) => reschedule(r, Date.now()));
  applyStartup();
  registerHotkeys(); // the backup may carry different shortcuts
  save(true); broadcast();
  return { path: res.filePaths[0] };
});

ipcMain.handle('data:folder', () => shell.showItemInFolder(DATA_FILE()));

ipcMain.handle('win:action', (e, action) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  if (action === 'minimise') w.minimize();
  else if (action === 'maximise') w.isMaximized() ? w.unmaximize() : w.maximize();
  else if (action === 'close') w.close();
});

// previews share one handle, so Stop stops the preview and leaves real alerts ringing
ipcMain.handle('preview:sound', (e, sound) => playViaWorker({ id: 'preview', sound: { ...sound, volume: (sound.volume ?? 1) * (db.settings.masterVolume ?? 1) } }));
ipcMain.handle('preview:tts', (e, tts) => playViaWorker({ id: 'preview', tts }));
ipcMain.handle('worker:stop', () => playViaWorker({ stop: true, id: 'preview' }));

/* ---------------------------------------------------------------- windows */

let mainWin = null;
let tray = null;
let hotkeyErrors = []; // shortcut names Windows would not give us

function createMain() {
  mainWin = new BrowserWindow({
    width: 460, height: 880,
    minWidth: 380, minHeight: 560,
    show: false,
    frame: false,
    backgroundColor: '#000000',
    icon: ICON,
    title: 'Reminders',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  mainWin.loadFile(path.join(__dirname, 'ui', 'index.html'));
  mainWin.on('close', (e) => {
    if (!app.isQuitting && db.settings.closeToTray) { e.preventDefault(); mainWin.hide(); }
  });
  mainWin.on('minimize', (e) => {
    if (db.settings.minimiseToTray) { e.preventDefault(); mainWin.hide(); }
  });
  return mainWin;
}

function showMain(view) {
  if (!mainWin || mainWin.isDestroyed()) createMain();
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
  if (view) mainWin.webContents.send('nav', view);
}

function nextUp() {
  const times = db.reminders.filter((r) => r.enabled && r.nextFire).map((r) => r);
  if (!times.length) return null;
  return times.reduce((a, b) => (a.nextFire < b.nextFire ? a : b));
}

let lastTooltip = '';
function updateTrayTooltip() {
  if (!tray) return;
  const n = nextUp();
  let tip = 'Reminders — nothing scheduled';
  if (n) {
    const t = new Date(n.nextFire).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: !db.settings.clock24h });
    tip = `Reminders — next: ${n.title || 'Reminder'} at ${t}`;
  }
  if (tip === lastTooltip) return; // called every second; only the text matters
  lastTooltip = tip;
  tray.setToolTip(tip);
}

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  const menu = () => Menu.buildFromTemplate([
    { label: 'Open Reminders', click: () => showMain() },
    { label: 'Quick add…', click: () => showMain('quickadd') },
    { type: 'separator' },
    { label: 'Snooze all active (5 min)', click: () => ipcMain.emit('tray:snooze') },
    { label: 'Dismiss all active', click: () => dismissAllOpen() },
    {
      label: 'Pause alerts',
      submenu: [30, 60, 120, 480].map((m) => ({
        label: `${m >= 60 ? m / 60 + ' hour' + (m > 60 ? 's' : '') : m + ' min'}`,
        click: () => { pausedUntil = Date.now() + m * MIN; broadcast(); },
      })).concat([{ label: 'Resume now', click: () => { pausedUntil = 0; broadcast(); } }]),
    },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: db.settings.startOnStartup,
      click: (i) => { db.settings.startOnStartup = i.checked; applyStartup(); save(); broadcast(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } },
  ]);
  tray.on('click', () => (mainWin && mainWin.isVisible() ? mainWin.hide() : showMain()));
  tray.on('right-click', () => tray.popUpContextMenu(menu()));
  tray.setContextMenu(menu());
  updateTrayTooltip();
}

ipcMain.on('tray:snooze', () => snoozeAllOpen(db.settings.defaultSnooze || 5));

function applyStartup() {
  const opts = { openAtLogin: !!db.settings.startOnStartup, openAsHidden: !!db.settings.startMinimised };
  if (!app.isPackaged) {
    // dev: point the shortcut at electron.exe with this project as the argument
    opts.path = process.execPath;
    opts.args = [path.resolve(__dirname, '..')];
  } else {
    opts.args = db.settings.startMinimised ? ['--hidden'] : [];
  }
  app.setLoginItemSettings(opts);
}

function registerHotkeys() {
  globalShortcut.unregisterAll();
  const h = db.settings.hotkeys || {};
  hotkeyErrors = [];
  // a shortcut another app already owns fails quietly — say so instead
  const reg = (name, accel, fn) => {
    if (!accel) return;
    try { if (!globalShortcut.register(accel, fn)) hotkeyErrors.push(name); }
    catch { hotkeyErrors.push(name); }
  };
  reg('quickAdd', h.quickAdd, () => showMain('quickadd'));
  reg('snoozeAll', h.snoozeAll, () => ipcMain.emit('tray:snooze'));
  reg('dismissAll', h.dismissAll, () => dismissAllOpen());
}

/* ------------------------------------------------------------------- boot */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showMain());

  app.whenReady().then(() => {
    app.setAppUserModelId('com.glorious.reminders'); // required for Windows toast titles
    load();
    db.reminders.forEach((r) => { if (r.enabled && r.nextFire == null) reschedule(r, Date.now()); });
    createMain();
    buildTray();
    applyStartup();
    registerHotkeys();

    const hidden = process.argv.includes('--hidden') || db.settings.startMinimised
      || app.getLoginItemSettings().wasOpenedAsHidden;
    if (!hidden) mainWin.once('ready-to-show', () => mainWin.show());

    tick();
    tickHandle = setInterval(tick, 1000);
    powerMonitor.on('resume', () => tick());
  });

  app.on('window-all-closed', (e) => { /* tray app: stay alive */ });
  app.on('before-quit', () => { app.isQuitting = true; clearInterval(tickHandle); save(true); });
  app.on('will-quit', () => globalShortcut.unregisterAll());
}
