# Bug report — Glorious Reminder

Full read of `src/` and `tools/` (2,797 lines). Findings are ordered by severity.
Anything marked **verified** was reproduced by running the real code, not just read.

> **Status: all 28 fixed.** `npm test` is green, with regression checks added for
> the schedule and quick-add fixes. See [Fixes applied](#fixes-applied) at the end.
> The findings are kept as written so the reasoning behind each change survives.

---

## High

### 1. A one-off reminder set for earlier today is silently disabled — **verified**
`src/main.js:87` (`reschedule`) and `src/main.js:484` (`reminder:save`)

```js
function reschedule(r, from) {
  r.nextFire = r.enabled ? computeNext(r, from) : null;
  if (r.enabled && !r.nextFire && r.repeat?.type === 'once') r.enabled = false;  // <— flips it here
}

ipcMain.handle('reminder:save', (e, r) => {
  reschedule(r, Date.now());
  if (r.enabled && !r.nextFire && r.repeat?.type === 'once') {   // <— r.enabled is already false
    r.date = isoDate(Date.now() + DAY); ...                      //     dead branch
  }
```

The "rolls to tomorrow, like an alarm clock" branch can never run, because
`reschedule` disabled the reminder one line earlier. Saving "Once, 09:00" at 14:00
produces `{enabled: false, nextFire: null}` — the reminder appears greyed out
immediately after being created, and the editor's `isNew → enabled = true` is undone.

Same root cause breaks `reminder:toggle` (`main.js:503`): switching a past one-off
back on flips it straight off again, so the toggle looks broken.

**Fix:** do the roll-forward test before rescheduling, or stop `reschedule` from
mutating `enabled` and let the callers decide.

### 2. Every challenge is bypassable with one click
`src/alert/alert.js:104` (in `actionRow`), also `alert.js:213` (banner body)

```js
const open = el('button', 'btn ghost small', 'Open app');
open.onclick = () => finish('open-app');     // finish(), not attempt()
```

`attempt()` is the function that gates on the challenge; `finish()` skips it.
`actionRow()` is used by *every* renderer including `takeover` (`alert.js:272`),
so the "no escape until the challenge is solved" alert closes on a single click
of **Open app**. Main then runs `closeAlert(alertId, true)` (`main.js:471`), which
forces the lock open.

**Fix:** `open.onclick = () => attempt('open-app')`.

### 3. Keyboard shortcuts fire while typing into the challenge
`src/alert/alert.js:422`

```js
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && P.kind !== 'takeover') attempt('dismiss');
  else if (e.key === 'Enter') attempt('done');
  else if (e.key.toLowerCase() === 's' && P.snooze?.enabled) attempt('snooze', P.snooze.minutes);
});
```

No check on `e.target`, and keydown bubbles out of the challenge `<input>`:

- typing **s** — present in four of the five built-in phrases, and in
  `discipline`/`schedule`/`consistent` — snoozes the alert immediately, because
  `attempt` only gates snooze when `challenge.blockSnooze` is set.
- **Enter** re-enters `showChallenge`, which does `box.innerHTML = ''` and restarts
  at round 1, wiping progress on a 3/5-round challenge.

**Fix:** bail out when the challenge box is visible or when the event target is an
input.

### 4. The app cannot quit while a locked alert is open
`src/main.js:238`

```js
win.on('close', (e) => {
  const rec = openAlerts.get(payload.alertId);
  if (rec && rec.locked && !rec.releasing) e.preventDefault();
});
```

`before-quit` sets `app.isQuitting` (`main.js:713`) but this handler never reads it.
A prevented close cancels `app.quit()`, so Tray → Quit silently does nothing while
a challenge alert is on screen. Only Task Manager gets out.

**Fix:** `if (rec && rec.locked && !rec.releasing && !app.isQuitting) e.preventDefault();`

### 5. Maths challenge renders an undefined operator at hard difficulty — **verified**
`src/alert/alert.js:499`

```js
const op = lvl === 0 ? '+' : ['+', '−', '×'][(Math.random() * (lvl + 2)) | 0];
```

`hard` is `lvl = 2`, so the index range is 0–3 and index 3 is out of bounds.
20,000 samples: `+ 5161, × 5049, − 4929, undefined 4861` — **24% of hard problems
display `45 undefined 33 = ?`** and silently expect the product. Unsolvable in
practice, on the alert type people pick precisely because they can't be trusted to
dismiss it.

**Fix:** `[(Math.random() * Math.min(3, lvl + 2)) | 0]`.

### 6. Corrupt or unreadable `data.json` is silently overwritten with defaults
`src/main.js:45` (`load`) and `src/main.js:63` (`save`)

`load()` swallows every failure with `catch {}`, leaving `db` at defaults. The next
dirty tick calls `save()`, which overwrites the user's file 400 ms later. A partial
write (the app is killed mid-`writeFileSync` — not atomic) or a transient file lock
therefore costs every reminder, with no message anywhere. `save`'s own failure path
is `console.error` only, which nobody sees in a packaged build.

**Fix:** write `data.json.tmp` then `fs.renameSync`; on a parse failure, rename the
bad file to `data.json.bak`, refuse to save over it, and surface it in the UI.

---

## Medium

### 7. Custom scramble words with a capital letter are unsolvable — **verified**
`src/alert/alert.js:603` — `input.value.trim().toLowerCase() === word`, but `word`
comes from `challenge.words`, typed by the user in the editor (`editor.js:253`) and
stored verbatim. `"Guitar"` never matches `"guitar"`. Lowercase both sides.

### 8. Escalation never fires for notification / tray / sound / speech alerts
`src/main.js:359-367`, `main.js:418`, guard at `main.js:378`

Those four kinds call `openAlerts.delete(payload.alertId)` as soon as they've been
dispatched, and the escalation timeout starts with
`if (!openAlerts.has(payload.alertId)) return;`. The editor offers "Escalate if
ignored" for all 14 kinds (`editor.js:229`), so the four quietest ones — exactly the
ones you'd want to escalate — silently never do.

### 9. Early warnings ignore "Pause alerts"
`src/main.js:116-124` vs `main.js:135`

The pre-alert loop runs before the `pausedUntil` check and has no guard of its own,
so pre-alert banners keep popping while alerts are paused. (Do-not-disturb *is*
honoured, because that check lives in `dispatch`.) Move the pause test up, or check
`pausedUntil` in `preAlert`.

### 10. Timers ring at launch however stale they are
`src/main.js:143`

```js
const rang = db.timers.filter((t) => t.running && now >= t.endsAt);
```

Reminders get the `catchupMinutes` window (`main.js:128`); timers get nothing.
Close the app during a 10-minute pasta timer, open it a week later, and it rings as
if the pasta just finished. Apply the same catch-up window, or drop timers that
expired more than N minutes ago.

### 11. Looping sound-only / speak-aloud alerts can't be stopped
`src/main.js:365`

Both kinds delete themselves from `openAlerts` immediately, so `app:dismissAll`
(`main.js:536`), the tray "Dismiss all active" and the global dismiss hotkey all
iterate an empty map. A `sound` alert with `loop: true` plays until the app quits —
the only escape is Settings → Try a ringtone → Stop, which happens to hit the same
worker. Keep a record for these kinds, or have `dismissAll` also send `worker:stop`.

### 12. Alert actions aren't idempotent — duplicate history and duplicate snoozes
`src/main.js:449`

```js
const payload = rec?.payload || alertPayloads.get(e.sender.id);
```

The fallback keeps working after the record is gone, so a second action from the
same window is processed as if it were the first. Two ways in:

- double-clicking **Snooze** before the window closes → two history rows and two
  scheduled re-fires;
- `alertDisplay: 'all'` with a self-dismissing kind — `flash` (`alert.js:340`) and
  `countdown` (`alert.js:300`) call `finish('dismiss')` on every display at
  effectively the same instant → one entry per monitor.

**Fix:** a `done` flag on the payload in the renderer, and drop the action in main
when the alert is no longer open.

### 13. Import is unvalidated and half-applied
`src/main.js:557`

- Only `reminders` and `settings` are imported — `timers`, `history` and `stats`
  from the backup are dropped, though `data:export` writes all of them.
- `registerHotkeys()` isn't called, so imported `settings.hotkeys` are shown in the
  UI but the old accelerators stay registered.
- No shape validation. A reminder without `time` crashes the list render at
  `app.js:112` (`a.time.localeCompare`), leaving a blank Reminders tab.

### 14. User-supplied strings are injected as HTML into alert windows
`src/alert/alert.js:10` — `el(tag, cls, html)` assigns `innerHTML`, and `esc()` is
applied to title/message but not to:

| field | where |
|---|---|
| `P.icon` | `alert.js:168`, `:185`, `:200`, `:267` |
| `P.tag` (ticker strip label) | `alert.js:227` |
| `P.doneLabel` | `alert.js:79` |

All three are free-text editor fields (`editor.js:148`, `:222`) that also arrive via
imported backups. The alert window loads the same preload as the main window, so
injected script reaches the entire `api` surface — `deleteReminder`, `setSettings`,
`importData` — and the CSP allows `'unsafe-inline'` (`alert.html:5`). Mostly
self-inflicted, but "import someone's backup" is an untrusted-input path.

**Fix:** `esc()` those three, or make `el()` take text and set `textContent`.

### 15. Quick-add matches weekday prefixes inside ordinary words — **verified**
`src/ui/app.js:279`

```js
const dayIdx = DAYNAMES.findIndex((d) => new RegExp(`\\b${d.toLowerCase()}[a-z]*\\b`).test(s));
```

`\bsun[a-z]*\b` matches `sunbathe`, `sunscreen`; `\bmon[a-z]*\b` matches `monitor`;
`\bsat[a-z]*\b` matches `satsuma`. With `repeat.type === 'once'`, `app.js:326` then
walks the date forward to that weekday:

```
"in 30m sunbathe"   -> Sun  ->  fires next Sunday, not in 30 minutes
"monitor the build" -> Mon
```

**Fix:** require the full day name or the exact 3-letter abbreviation
(`(sun|sunday)` style alternation), not a prefix wildcard.

---

## Low / polish

| # | Location | Finding |
|---|---|---|
| 16 | `app.js:488` | Stopwatch RAF chains accumulate — `sw.raf` is assigned but never `cancelAnimationFrame`'d, so every re-render while running (nav, `state:changed`) starts another loop. |
| 17 | `main.js:429` | `snoozeAllOpen` doesn't decrement `snooze.left`, so the tray/hotkey snooze-all ignores the snooze limit. |
| 18 | `main.js:511` | "Test alert now" logs a real `fired` entry to history *and* stats — testing skews the weekly numbers. |
| 19 | `main.js:329` | Pre-alerts also log as `fired`, double-counting every reminder that has an early warning. |
| 20 | `app.js:557`, `app.js:72` | Dead settings: `weekStart`, `showSeconds` and `animations` are never read anywhere; `theme: 'system'` exists in defaults but isn't in the dropdown, so a `system` value shows as "Dark" without saving. |
| 21 | `sounds.js:115` | `Sounds.stopAll()` is never called. |
| 22 | `schedule.js:52`, `:59` | Monthly is capped at day 28 (`Math.min(rep.day, 28)` + editor `max=28`), so "last day of month" is unreachable; yearly accepts 31/02 and silently rolls to 3 March (**verified**). |
| 23 | `schedule.js:36` | Interval repeats anchor on the time picker (`r.anchor` is never set by anything), so "every 30 min" created at 09:00 with the picker on 23:00 does nothing until 23:00. Not wrong, but nothing in the editor says so. |
| 24 | `main.js:681` | `globalShortcut.register` failures are swallowed — a shortcut already owned by another app shows as configured but never fires. |
| 25 | `main.js:119` | Pre-alerts need a tick inside a 2-second window; a sleep/wake or a stalled tick drops the early warning entirely, and the `powerMonitor.on('resume')` tick can't recover it. |
| 26 | `tools/shots.js:69` | **verified** — `\b` inside a template literal is a backspace character, not a word boundary, so the injected regex `/\banim\b|\ba-[a-z]+\b/g` matches nothing and entrance-animation classes are never stripped before capture. Use `\\b`. |
| 27 | `tools/smoke.js:100` | `arguments[2]` inside an arrow function resolves to `watch`'s arguments (length 2) → always `undefined`, so console text can be lost and the "no console errors" assertion is weaker than it looks. `smoke.js` also duplicates `tools/fixture.js` instead of requiring it. |
| 28 | `main.js:151` | `updateTrayTooltip()` runs every second regardless of whether anything changed. |

---

---

## Fixes applied

| # | What changed |
|---|---|
| 1 | The roll-to-tomorrow rule moved into `schedule.js` as `rollForward()`, a pure function, and `reminder:save` / `reminder:toggle` now go through `rescheduleOrRoll()`. `tick()` still uses plain `reschedule`, so a one-off that has *fired* still switches itself off. Four checks in `smoke.js`. |
| 2 | "Open app" and the banner body call `attempt()`, so they face the challenge like every other way out. |
| 3 | The keydown handler ignores everything while the challenge box is open or the target is an input. |
| 4 | The alert close guard also checks `app.isQuitting`. |
| 5 | The operator is picked from the array's own length; easy stays addition-only. |
| 6 | `save()` writes a temp file and renames it. `load()` no longer swallows a parse failure: it keeps the bad file as `data.json.bak`, starts fresh, and reports it. Read *and* write failures surface as a toast via `ioError` in `state:get`. |
| 7 | The scramble word is lowercased before it is shuffled and compared. |
| 8, 11 | New `retire()` decides when a windowless alert leaves `openAlerts` — it stays while a sound is looping or an escalation is pending, so both now work. `closeAlert()` sends `worker:stop` for alerts that ring in the worker. |
| 9 | The pre-alert loop checks `pausedUntil`. |
| 10 | Timers get the same `catchupMinutes` window as reminders; a stale one is logged as missed instead of ringing. |
| 12 | `alert:action` ignores anything for an alert that is no longer open, and `finish()` in the renderer only fires once. |
| 13 | Import validates the file, brings timers/history/stats across, normalises settings and re-registers the shortcuts. The same `saneReminder()` guard runs on `load()`, so a hand-edited data file cannot blank the list either. |
| 14 | `el()` sets `textContent`; the 17 `esc()` wrappers it made redundant are gone. Custom category icons are escaped where the main window builds HTML. |
| 15 | Quick-add matches whole day words (`sun`, `sunday`, `tues`…), not prefixes. |
| 16 | `paintSw()` cancels the pending frame before scheduling, so only one loop survives. |
| 17 | Snooze-all decrements the count and skips alerts that cannot or should not snooze. |
| 18, 19 | Test alerts are not logged at all; early warnings log as `early`, which the stats do not count. |
| 20 | `weekStart` and `showSeconds` deleted; `animations` now drives `html[data-anim]` in the app and forces `animation`/`effect` to none in alerts; theme gained a "Match Windows" option. |
| 21 | `Sounds.stopAll()` is what the worker uses to stop — two alerts can be ringing at once. |
| 22 | Monthly and yearly clamp to the real length of the month: day 31 means the 30th in April, 29 February means the 28th in a common year. Editor allows 1–31 and says so. |
| 23 | The editor spells out that an interval counts from the time above. |
| 24 | Failed shortcut registrations are collected and shown under the offending field. |
| 25 | Pre-alerts have a 15-second grace period instead of a single 2-second tick window. |
| 26 | `shots.js` strips animation classes with `classList`, no regex, no backspace trap. |
| 27 | `smoke.js` reads console messages through rest args (both Electron signatures, no deprecation warning) and uses the shared `tools/fixture.js`. |
| 28 | The tray tooltip is only set when the text actually changes. |

**Two more found while fixing, both in the same families:**

- Quick add applied its "evening" rule to times it should not have: at 19:44,
  `tomorrow 6:15 flight` became 18:15 and `every day 7:30 vitamins` became 19:30.
  The +12 nudge is now limited to a bare hour meant for today. This is what made
  the smoke test fail after midday; it is covered by the existing cases now.
- Custom category icons came from imported backups unescaped into the main
  window's HTML — same class as #14, escaped at the three render sites.
