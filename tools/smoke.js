/* Smoke test: schedule maths + every UI screen + every alert type.
   Run: npm test   (electron tools/smoke.js) */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const { computeNext, rollForward, isoDate, DAY } = require('../src/shared/schedule');

app.setPath('userData', path.join(app.getPath('temp'), 'glorious-reminder-smoke'));

const fails = [];
const check = (name, fn) => {
  try { fn(); console.log('  ok   ' + name); }
  catch (e) { fails.push(name); console.log('  FAIL ' + name + '\n       ' + e.message); }
};

// never let a rejected promise leave the test hanging
process.on('unhandledRejection', (e) => {
  console.log('\nUNHANDLED: ' + (e && e.stack || e));
  app.exit(1);
});
setTimeout(() => { console.log('\nTIMEOUT — test took too long'); app.exit(1); }, 90000).unref?.();

/* ------------------------------------------------- 1. scheduling maths */

function scheduleTests() {
  console.log('\nschedule');
  const mon = new Date(2026, 7, 17, 10, 0, 0).getTime(); // Monday 17 Aug 2026, 10:00

  check('daily rolls to tomorrow when today has passed', () => {
    const t = computeNext({ time: '09:00', repeat: { type: 'daily' } }, mon);
    assert.strictEqual(new Date(t).getDate(), 18);
    assert.strictEqual(new Date(t).getHours(), 9);
  });

  check('daily stays today when the time is still ahead', () => {
    const t = computeNext({ time: '18:30', repeat: { type: 'daily' } }, mon);
    assert.strictEqual(new Date(t).getDate(), 17);
  });

  check('weekdays skips the weekend', () => {
    const fri = new Date(2026, 7, 21, 12, 0).getTime();
    const t = computeNext({ time: '09:00', repeat: { type: 'weekdays' } }, fri);
    assert.strictEqual(new Date(t).getDay(), 1); // Monday
  });

  check('weekly picks the next selected day', () => {
    const t = computeNext({ time: '08:00', repeat: { type: 'weekly', days: [3, 6] } }, mon);
    assert.strictEqual(new Date(t).getDay(), 3);
  });

  check('interval lands on the next multiple, never in the past', () => {
    const t = computeNext({ time: '00:00', repeat: { type: 'interval', every: 45 } }, mon);
    assert.ok(t > mon, 'must be in the future');
    assert.ok(t - mon <= 45 * 60000, 'within one interval');
  });

  check('interval honours its active-hours window', () => {
    const night = new Date(2026, 7, 17, 2, 0).getTime();
    const t = computeNext({ time: '00:00', repeat: { type: 'interval', every: 30, window: { from: '08:00', to: '22:00' } } }, night);
    assert.strictEqual(new Date(t).getHours(), 8);
  });

  check('interval window that wraps past midnight', () => {
    const noon = new Date(2026, 7, 17, 12, 0).getTime();
    const t = computeNext({ time: '00:00', repeat: { type: 'interval', every: 60, window: { from: '22:00', to: '06:00' } } }, noon);
    assert.strictEqual(new Date(t).getHours(), 22);
  });

  check('monthly picks the requested day of month', () => {
    const t = computeNext({ time: '07:00', repeat: { type: 'monthly', day: 3 } }, mon);
    assert.strictEqual(new Date(t).getDate(), 3);
    assert.strictEqual(new Date(t).getMonth(), 8); // next month
  });

  check('monthly day 31 means the last day of a shorter month', () => {
    const apr = new Date(2026, 3, 5, 10, 0).getTime();
    assert.strictEqual(new Date(computeNext({ time: '07:00', repeat: { type: 'monthly', day: 31 } }, apr)).getDate(), 30);
  });

  check('yearly rolls to next year once past', () => {
    const t = computeNext({ time: '07:00', repeat: { type: 'yearly', day: 1, month: 1 } }, mon);
    assert.strictEqual(new Date(t).getFullYear(), 2027);
  });

  check('yearly 29 February falls back to the 28th in a common year', () => {
    const jan = new Date(2026, 0, 5, 10, 0).getTime();
    const d = new Date(computeNext({ time: '07:00', repeat: { type: 'yearly', day: 29, month: 2 } }, jan));
    assert.strictEqual(d.getMonth(), 1);
    assert.strictEqual(d.getDate(), 28);
  });

  check('one-off in the past is finished', () => {
    assert.strictEqual(computeNext({ time: '09:00', date: '2026-08-17', repeat: { type: 'once' } }, mon), null);
  });

  check('end date stops the series', () => {
    assert.strictEqual(computeNext({ time: '09:00', repeat: { type: 'daily', until: '2026-08-17' } }, mon), null);
  });

  check('skipped dates are jumped over', () => {
    const t = computeNext({ time: '09:00', repeat: { type: 'daily', skipDates: ['2026-08-18'] } }, mon);
    assert.strictEqual(new Date(t).getDate(), 19);
  });

  check('a one-off set for earlier today rolls to tomorrow, not off', () => {
    const r = { time: '09:00', date: isoDate(mon), repeat: { type: 'once' } };
    assert.strictEqual(rollForward(r, mon), isoDate(mon + DAY));
  });

  check('a one-off still to come stays where it is', () => {
    const r = { time: '18:30', date: isoDate(mon), repeat: { type: 'once' } };
    assert.strictEqual(rollForward(r, mon), null);
  });

  check('a repeating reminder never rolls', () => {
    assert.strictEqual(rollForward({ time: '09:00', repeat: { type: 'daily' } }, mon), null);
  });

  check('an end date beats the roll', () => {
    const r = { time: '09:00', date: isoDate(mon), repeat: { type: 'once', until: isoDate(mon) } };
    assert.strictEqual(rollForward(r, mon), null);
  });
}

/* ------------------------------------------------- 2. the main process */

async function mainTests() {
  console.log('\nmain process');
  const dir = path.join(app.getPath('temp'), 'glorious-reminder-smoke-main');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const M = require('./main-stub')(dir);
  const fresh = () => { M.reset(); M.db = { reminders: [], timers: [], history: [], stats: {}, settings: { ...M.DEFAULT_SETTINGS } }; };
  const worker = () => M.log.filter((x) => x.channel === 'worker:play').map((x) => x.msg);

  check('"sound only" plays the ringtone and says nothing', () => {
    fresh();
    const r = { id: 'r1', title: 'Pills', note: 'Two blue', alert: { kind: 'sound', sound: { enabled: true } } };
    M.dispatch(M.buildPayload(r), r);
    assert.deepStrictEqual(worker().map((m) => !!m.tts), [false]);
  });

  check('"speak aloud" still falls back to the headline', () => {
    fresh();
    const r = { id: 'r1', title: 'Pills', note: 'Two blue', alert: { kind: 'speech' } };
    M.dispatch(M.buildPayload(r), r);
    assert.match(worker()[0].tts.text, /Pills/);
  });

  check('stopping one alert leaves the other ringing', () => {
    fresh();
    const mk = (id) => ({ id, title: id, alert: { kind: 'sound', sound: { enabled: true, loop: true } } });
    const a = M.buildPayload(mk('ra')), b = M.buildPayload(mk('rb'));
    M.dispatch(a, mk('ra')); M.dispatch(b, mk('rb'));
    M.log.length = 0;
    M.closeAlert(a.alertId, true);
    assert.strictEqual(worker()[0].id, a.alertId, 'the stop must name the alert it belongs to');
    assert.ok(M.openAlerts.has(b.alertId), 'the other alert is still going');
  });

  // the escalation timer is real, so let it fire
  fresh();
  const escR = { id: 'r1', title: 'Standup', alert: { kind: 'card', escalate: { after: 0.02, to: 'tray' } } };
  M.dispatch(M.buildPayload(escR), escR);
  const windowsBefore = M.log.filter((x) => x.window).length;
  await new Promise((r) => setTimeout(r, 150));
  check('escalating to a windowless type does not open a window', () => {
    assert.strictEqual(M.log.filter((x) => x.window).length, windowsBefore, 'a tray balloon must not become a full-screen card');
    assert.strictEqual([...M.openAlerts.values()].pop().payload.kind, 'tray');
  });

  check('an escalation does not escalate again', () => {
    const rec = [...M.openAlerts.values()].pop();
    assert.ok(rec.payload.escalated);
    assert.strictEqual(rec.timeouts.length, 0, 'a second escalation would loop for ever');
  });

  check('a test alert neither logs nor escalates', () => {
    fresh();
    const r = { id: 'r1', title: 'Standup', alert: { kind: 'card', escalate: { after: 30, to: 'takeover' } } };
    M.fireReminder({ ...r }, { preview: true });
    const rec = [...M.openAlerts.values()].pop();
    assert.strictEqual(M.db.history.length, 0);
    assert.strictEqual(rec.timeouts.length, 0);
    rec.timeouts.forEach(clearTimeout);
  });

  check('a ticker never carries a challenge it cannot show', () => {
    fresh();
    const r = { id: 'r1', title: 'Stand up', challenge: { type: 'type', difficulty: 'hard' }, alert: { kind: 'ticker' } };
    assert.strictEqual(M.buildPayload(r).challenge, null);
    assert.ok(M.buildPayload({ ...r, alert: { kind: 'takeover' } }).challenge, 'a takeover still gets one');
  });

  check('timing out is not recorded as being dealt with', () => {
    fresh();
    const r = { id: 'r1', title: 'Stand up', alert: { kind: 'banner', duration: 8 } };
    M.dispatch(M.buildPayload(r), r);
    M.handlers.get('alert:action')({ sender: { id: 1 } }, { alertId: [...M.openAlerts.keys()][0], action: 'expire' });
    assert.strictEqual(M.db.history[0].action, 'expired');
    assert.strictEqual(M.db.stats[isoDate(Date.now())].dismissed, 0, 'must not count towards "done this week"');
  });

  check('dismiss-all is written to history', () => {
    fresh();
    const r = { id: 'r1', title: 'Stand up', alert: { kind: 'card' } };
    M.dispatch(M.buildPayload(r), r);
    M.dismissAllOpen();
    assert.strictEqual(M.db.history.filter((h) => h.action === 'dismissed').length, 1);
  });

  // the next two make load() report a failure — that console.error is the point, not noise
  const quiet = console.error;
  console.error = () => {};

  check('an unreadable data file is kept, not overwritten', () => {
    const file = path.join(dir, 'data.json');
    const mine = { reminders: [{ id: 'keep', title: 'Anniversary', time: '09:00', enabled: true, repeat: { type: 'yearly', day: 3, month: 6 } }] };
    fs.writeFileSync(file, JSON.stringify(mine));
    const real = fs.readFileSync;
    fs.readFileSync = (f, ...a) => {
      if (String(f) === file) { const e = new Error('locked'); e.code = 'EBUSY'; throw e; }
      return real.call(fs, f, ...a);
    };
    try { fresh(); M.load(); M.save(true); } finally { fs.readFileSync = real; }
    assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).reminders.length, 1, 'the file was overwritten');
    assert.match(M.ioError || '', /could not be read/);
  });

  check('unparseable JSON is set aside and reported', () => {
    const file = path.join(dir, 'data.json');
    fs.writeFileSync(file, '{ this is not json');
    fresh();
    M.load();
    assert.ok(fs.existsSync(file + '.bak'), 'the original should survive as .bak');
    assert.match(M.ioError || '', /kept as/);
    fs.rmSync(file + '.bak', { force: true });
    fs.rmSync(file, { force: true });
  });

  console.error = quiet;

  check('an id from a backup cannot carry markup', () => {
    const file = path.join(dir, 'data.json');
    fs.writeFileSync(file, JSON.stringify({
      reminders: [{ id: 'x" onmouseover="pwn()', title: 'Hi', time: '09:00', enabled: true }],
      timers: [{ id: '"><script>', label: 'T', total: 60, endsAt: Date.now() }],
    }));
    fresh();
    M.load();
    assert.match(M.db.reminders[0].id, /^[\w-]+$/);
    assert.match(M.db.timers[0].id, /^[\w-]+$/);
    fs.rmSync(file, { force: true });
  });

  check('stats are pruned on the same schedule as history', () => {
    fresh();
    M.db.settings.keepHistoryDays = 30;
    M.db.stats['2001-01-01'] = { fired: 9, dismissed: 0, snoozed: 0, missed: 0 };
    M.dispatch(M.buildPayload({ id: 'r1', title: 'x', alert: { kind: 'card' } }), null);
    M.handlers.get('alert:action')({ sender: { id: 1 } }, { alertId: [...M.openAlerts.keys()][0], action: 'dismiss' });
    assert.strictEqual(M.db.stats['2001-01-01'], undefined);
  });

  check('keepHistoryDays has a default', () => assert.strictEqual(M.DEFAULT_SETTINGS.keepHistoryDays, 30));
}

/* -------------------------------------------- 3. renderer smoke helpers */

const errors = [];
function watch(win, label) {
  // Electron 43 passes one event object; older versions pass (event, level, message).
  // Rest args, or Electron reports the multi-argument form as deprecated.
  win.webContents.on('console-message', (...a) => {
    const lvl = a[0]?.level ?? a[1];
    const text = a[0]?.message ?? a[2];
    if (lvl === 'error' || lvl === 3) errors.push(`${label}: ${text}`);
  });
  win.webContents.on('did-fail-load', (_e, code, desc) => errors.push(`${label}: load failed ${code} ${desc}`));
  win.webContents.on('render-process-gone', (_e, d) => errors.push(`${label}: renderer gone ${d.reason}`));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const fixture = require('./fixture');

/* --------------------------------------------------------------- 4. run */

app.whenReady().then(async () => {
  scheduleTests();
  await mainTests();

  // stub every channel the renderers use
  const payloads = new Map();
  ipcMain.handle('state:get', () => fixture());
  ipcMain.handle('alert:payload', (e) => payloads.get(e.sender.id) || null);
  for (const ch of ['reminder:save', 'reminder:delete', 'reminder:toggle', 'reminder:test', 'settings:set',
    'timer:set', 'app:pause', 'app:snoozeAll', 'app:dismissAll', 'dialog:pickFile', 'data:export',
    'data:import', 'data:folder', 'win:action', 'preview:sound', 'preview:tts', 'worker:stop', 'alert:action']) {
    ipcMain.handle(ch, () => null);
  }

  const opts = {
    show: false, width: 460, height: 900,
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'), contextIsolation: true },
  };

  console.log('\nmain window');
  const win = new BrowserWindow(opts);
  watch(win, 'ui');
  await win.loadFile(path.join(__dirname, '..', 'src', 'ui', 'index.html'));
  await wait(700);

  // a throwing script must fail its check, not abort the run
  const run = (wc, js) => wc.executeJavaScript(js).catch((e) => { errors.push(`script "${js.slice(0, 40)}": ${e.message}`); return null; });
  const q = (js) => run(win.webContents, js);

  const rows = await q('document.querySelectorAll(".row").length');
  check('a row per reminder', () => assert.strictEqual(rows, fixture().reminders.length));
  const nextup = await q('document.querySelector(".nextup .v")?.textContent || ""');
  check('next-up banner shows the soonest reminder', () => assert.ok(/Take pills/.test(nextup), nextup));

  for (const v of ['timer', 'stopwatch', 'history', 'settings', 'reminders']) {
    await q(`go(${JSON.stringify(v)})`);
    await wait(120);
    const has = await q(`document.querySelector("#view-${v}").innerHTML.length`);
    check(`${v} view renders`, () => assert.ok(has > 200, `only ${has} chars`));
  }

  await q('openEditor(S.reminders[0])');
  await wait(200);
  const sections = await q('document.querySelectorAll(".sheet .section").length');
  check('editor opens with every section', () => assert.ok(sections >= 9, `${sections} sections`));
  const kindCards = await q('document.querySelectorAll("[data-kind]").length');
  check('all 14 alert types offered', () => assert.strictEqual(kindCards, 14));
  const challengeCards = await q('document.querySelectorAll("[data-ch]").length');
  check('all 8 challenges offered', () => assert.strictEqual(challengeCards, 8));

  // switching type keeps the reminder valid and swaps in that type's template
  await q('document.querySelector(\'[data-kind="takeover"]\').click()');
  await wait(150);
  const kind = await q('E.alert.kind + "/" + E.alert.template');
  check('choosing a type applies its template', () => assert.strictEqual(kind, 'takeover/redalert'));

  /* Every field is a flex row of label + control. If the control's basis takes the
     whole row the label collapses to nothing and `overflow-wrap: anywhere` breaks
     its text one letter per line — so sweep each conditional state for a starved
     label or a row wider than the sheet, at the narrowest window the app allows
     and again at its default width. */
  const LAYOUT = `(() => {
    const body = document.querySelector('.sheet .body'), lim = body.clientWidth, bad = [];
    body.querySelectorAll('.field label').forEach((l) => {   // sheet only — the hidden settings view measures 0 wide
      const w = l.getBoundingClientRect().width;
      if (w < 90) bad.push((l.childNodes[0].textContent || '').trim().slice(0, 20) + ' label=' + Math.round(w) + 'px');
    });
    body.querySelectorAll('*').forEach((n) => {
      const over = n.offsetLeft + (n.offsetWidth || 0) - lim;
      if (over > 1) bad.push(n.tagName.toLowerCase() + '.' + n.className + ' overflows by ' + Math.round(over) + 'px');
    });
    return bad;
  })()`;
  const kindIds = await q('window.Templates.kinds.map((k) => k.id)') || [];
  const chalIds = await q('window.Templates.challenges.map((c) => c.id)') || [];
  const STATES = [
    ...['once', 'daily', 'weekly', 'interval', 'monthly', 'yearly'].map((t) => [`repeat ${t}`,
      `E.repeat = { type: '${t}', days: [1, 3], every: 30, day: 15, month: 6, window: { from: '08:00', to: '22:00' } };`]),
    ...kindIds.map((k) => [`kind ${k}`, `E.alert = { ...E.alert, kind: '${k}' };`]),
    ...chalIds.map((c) => [`challenge ${c}`, `E.challenge = { type: '${c}', difficulty: 'hard', seconds: 7, words: ['a', 'b'] };`]),
    ['speech on', 'E.alert.tts = { enabled: true, rate: 1, pitch: 1, repeat: 2 };'],
    ['escalation on', "E.alert.escalate = { after: 60, to: 'takeover' };"],
    ['checklist', "E.alert.checklist = ['Wallet', 'Keys']; E.alert.requireChecklist = true;"],
    // a long path with nowhere to break is what makes a starved label look worst
    ['long media path', "E.alert.media = 'C:/Users/someone/Pictures/a-very-long-name-with-no-spaces-in-it.gif';"],
  ];
  for (const w of [380, 460]) {   // 380 is minWidth in main.js — the tightest the user can go
    win.setSize(w, 900);
    await wait(150);
    const broken = [];
    for (const [name, mutate] of STATES) {
      await q(`(() => { openEditor(S.reminders[0]); ${mutate} paintEditor(false); })()`);
      for (const b of await q(LAYOUT) || []) broken.push(`${name}: ${b}`);
    }
    check(`editor fields hold their shape at ${w}px`, () => assert.strictEqual(broken.length, 0,
      `${broken.length} broken, first few:\n       ` + broken.slice(0, 6).join('\n       ')));
  }
  win.setSize(460, 900);
  await q('closeEditor()');

  console.log('\nquick add parsing');
  // the date matters as much as the time — "tomorrow 7:30" landing on the right
  // clock but the wrong day is exactly the bug this pins down
  const day = (r) => isoDate(new Date(r.date + 'T' + r.time).getTime());
  const inDays = (n) => isoDate(Date.now() + n * DAY);
  const cases = [
    ['in 20m tea', (r) => r.title === 'Tea' && r.repeat.type === 'once'],
    ['every weekday 9am standup', (r) => r.repeat.type === 'weekdays' && r.time === '09:00'],
    ['every day 7:30 vitamins', (r) => r.repeat.type === 'daily' && r.time === '07:30'],
    ['tomorrow 6:15 flight', (r) => r.time === '06:15' && r.repeat.type === 'once' && day(r) === inDays(1)],
    ['tomorrow 23:50 late one', (r) => r.time === '23:50' && day(r) === inDays(1)],
    ['tomorrow 00:05 early one', (r) => r.time === '00:05' && day(r) === inDays(1)],
    // a bare hour is a time when a day is named, and taken at face value
    ['tomorrow 6 flight', (r) => r.time === '06:00' && day(r) === inDays(1) && r.title === 'Flight'],
    ['every 30 minutes drink water', (r) => r.repeat.type === 'interval' && r.repeat.every === 30],
    // a weekday name inside another word is not a weekday
    ['in 30m sunbathe', (r) => r.title === 'Sunbathe' && new Date(r.date + 'T' + r.time) - Date.now() < 864e5],
    ['saturday 10:00 market', (r) => new Date(r.date + 'T' + r.time).getDay() === 6],
    // a bare number is part of the text, not a time — the title must keep it
    ['buy 2 pizzas', (r) => r.title === 'Buy 2 pizzas'],
    ['call mum about the 5 year plan', (r) => /5 year plan/.test(r.title)],
    ['at 7 stretch', (r) => r.time.endsWith(':00') && /^(07|19):00$/.test(r.time)],
  ];
  for (const [text, ok] of cases) {
    const r = await q(`JSON.stringify(parseQuick(${JSON.stringify(text)}))`);
    check(`"${text}"`, () => assert.ok(ok(JSON.parse(r)), r));
  }

  console.log('\nalert windows');
  const kinds = ['alarmclock', 'fullscreen', 'card', 'banner', 'ticker', 'sticky', 'takeover', 'countdown', 'matrix', 'flash'];
  for (const k of kinds) {
    const w = new BrowserWindow({ ...opts, width: 900, height: 600 });
    watch(w, `alert:${k}`);
    payloads.set(w.webContents.id, {
      alertId: 'test', reminderId: 'r1', kind: k,
      template: (require('fs').readFileSync(path.join(__dirname, '..', 'src', 'shared', 'templates.js'), 'utf8').match(new RegExp(`id: '([a-z-]+)', name: '[^']+', kind: '${k}'`)) || [, 'aurora'])[1],
      title: 'Take the pills', message: 'Two blue ones with water', accent: '#3e91f0',
      background: 'linear-gradient(135deg,#1e3a8a,#831843)', textColor: '#fff', dim: 0.5, blur: true,
      animation: 'fade', effect: 'confetti', fontSize: 1, duration: 0,
      sound: { enabled: false }, snooze: { enabled: true, minutes: 5, left: 3 },
      challenge: { type: 'math', difficulty: 'easy' }, checklist: ['Water', 'Pills'],
    });
    await w.loadFile(path.join(__dirname, '..', 'src', 'alert', 'alert.html'));
    await wait(320);
    // flash paints the background layer only — by design it has no content
    const kids = await run(w.webContents, k === 'flash'
      ? 'getComputedStyle(document.querySelector("#bg")).backgroundColor.length'
      : 'document.querySelector("#root").children.length');
    check(`${k} renders`, () => assert.ok(kids > 0, 'nothing rendered'));
    if (k === 'card') {
      const shown = await run(w.webContents,
        'document.querySelector(".challenge").classList.contains("hidden") + "|" + (document.querySelectorAll(".checkitem").length)');
      check('card shows checklist and hides the challenge until asked', () => assert.strictEqual(shown, 'true|2'));
      await run(w.webContents,'document.querySelector(".btn.primary").click()');
      await wait(150);
      const gate = await run(w.webContents,'!document.querySelector(".challenge").classList.contains("hidden")');
      check('dismissing raises the challenge', () => assert.strictEqual(gate, true));
    }
    w.destroy();
  }

  console.log('\nworker window');
  const wk = new BrowserWindow(opts);
  watch(wk, 'worker');
  await wk.loadFile(path.join(__dirname, '..', 'src', 'alert', 'worker.html'));
  await wait(200);
  wk.destroy();

  check('no console errors anywhere', () => assert.strictEqual(errors.length, 0, '\n       ' + errors.join('\n       ')));

  console.log(fails.length ? `\n${fails.length} failed: ${fails.join(', ')}\n` : '\nall good\n');
  app.exit(fails.length ? 1 : 0);
});
