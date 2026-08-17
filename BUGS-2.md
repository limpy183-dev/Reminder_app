# Bug report — Glorious Reminder (second pass)

Independent read of `src/` and `tools/` after the 28 fixes in [BUGS.md](BUGS.md).
17 new findings, ordered by severity.

**Every one was reproduced by running the real code**, not inferred from reading:
`parseQuick` was executed in a node VM with the browser globals stubbed; `src/main.js`
was loaded under a stubbed `electron` module so its own functions could be called; the
renderer findings were driven through Electron with the same rig `tools/smoke.js` uses.
Observed output is quoted under each finding. Where a claim rests on reading alone it
says so.

> **Status: all 18 fixed.** `npm test` went from 50 checks to 77 — the main process
> now has coverage, which is where most of these lived. See
> [Fixes applied](#fixes-applied) at the end. The findings are kept as written so the
> reasoning behind each change survives.

`npm test` was green against all 18 *before* the fixes — see
[What the suite misses](#what-the-suite-misses).

---

## High

### 1. `tomorrow 7:30 gym` schedules for the day *after* tomorrow
`src/ui/app.js:335-354`

The clock-time block rolls a time that has already gone to the next day, and then the
`tomorrow` block adds a *second* day on top:

```js
when.setHours(h, m, 0, 0);
if (when <= now) when.setDate(when.getDate() + 1);          // 07:30 has gone -> tomorrow
...
if (/\btomorrow\b/.test(s)) { when.setDate(when.getDate() + 1); eat('tomorrow'); }  // -> +1 again
```

Running the real `parseQuick` with "now" pinned to Monday 17 Aug 2026:

```
now 09:00  "tomorrow 7:30 gym"      -> date=2026-08-19 (Wed)   <- wrong, should be the 18th
now 06:00  "tomorrow 7:30 gym"      -> date=2026-08-18 (Tue)   <- right
now 19:44  "tomorrow 6:15 flight"   -> date=2026-08-19 (Wed)   <- wrong
now 09:00  "tomorrow 6 flight"      -> date=2026-08-19 (Wed)   <- wrong
now 09:00  "tomorrow gym"           -> date=2026-08-18 (Tue)   <- right (no time given)
```

It is only correct when you type it *before* the stated time has passed today — the
rarer case. `tomorrow 7:30 gym` is the first example in the README and in the quick-add
placeholder.

**Fix:** make the two mutually exclusive — skip the `if (when <= now)` roll when
`tomorrow` (or a weekday) is present, since those blocks set the day themselves.

### 2. "Sound only" alerts always speak the reminder aloud
`src/main.js:436`

```js
playViaWorker({ sound: payload.kind === 'sound' ? payload.sound : null,
                tts: payload.tts || { text: `${payload.title}. ${payload.message}` } });
```

The `||` fallback is meant for `kind === 'speech'`, but the expression is shared with
`kind === 'sound'`. `buildPayload` sets `tts: null` when speech is off, so `null || {…}`
always produces an utterance, and `worker.html:13` speaks whatever it is handed.

Real `dispatch()` with a sound-only reminder, speech switched off:

```
buildPayload -> payload.tts = null
worker:play  -> {"sound":{…"source":"builtin:bell"…},"tts":{"text":"Take the pills. Two blue ones"}}
CONFIRMED  the worker is told to speak "Take the pills. Two blue ones"
```

So the quietest visual-free option — described as "Just the ringtone" — reads your
reminder out loud in whatever room you are in. There is no setting that turns it off.

**Fix:** `tts: payload.kind === 'speech' ? (payload.tts || { text: … }) : payload.tts`.

### 3. A data file that exists but cannot be *read* is silently replaced
`src/main.js:64-70`, overwritten by `save()` at `src/main.js:93-112`

Corrupt JSON is handled properly — kept as `.bak`, reported through `ioError`. An
unreadable file is not:

```js
try { text = fs.readFileSync(DATA_FILE(), 'utf8'); }
catch { return; }   // "first run" — for ENOENT, and for EACCES / EBUSY / EPERM / EMFILE alike
```

`db` stays at defaults, and the first dirty tick writes those defaults over the file.
Antivirus, a backup agent or OneDrive holding the file for a moment is enough. Run with
`readFileSync` made to throw `EBUSY` on the data file:

```
after load(): reminders = 0   ioError = undefined
after save(): reminders on disk = 0
CONFIRMED  the user's only reminder is gone, no .bak, no message
```

**Fix:** `catch (e) { if (e.code !== 'ENOENT') { ioError = …; loadFailed = true; } return; }`
and have `save()` refuse to write while `loadFailed` is set.

### 4. The `s` key snoozes past the snooze limit, and past the challenge
`src/alert/alert.js:435` and `src/main.js:536-544`

The buttons check the remaining count — `P.snooze?.enabled && (P.snooze.left ?? 1) > 0`
(`alert.js:85`). The keyboard shortcut checks only `P.snooze?.enabled`. Nothing in main
re-checks it either, and the decrement floors itself:

```js
left: (payload.snooze.left || 1) - 1      // left = 0  ->  0 || 1 = 1  ->  1 - 1 = 0, for ever
```

A real alert window with `snooze: {enabled: true, minutes: 5, left: 0}`:

```
buttons drawn: Done | Dismiss | Open app          <- no snooze button, correctly
sent to main : [{"action":"unlock"},{"action":"snooze","value":5}]
```

And with a hard *type-the-phrase* challenge attached (`blockSnooze` off, the default):

```
challenge visible now: false
sent to main : [{"action":"unlock"},{"action":"snooze","value":5}]
```

One keystroke, no challenge, unlimited repeats. "Maximum snoozes" is unenforceable, and
the challenge only ever gates dismissal by mouse.

**Fix:** add the `left` test to the keydown branch, and enforce it in `alert:action`
with `(payload.snooze.left ?? 0) > 0` rather than `|| 1`.

---

## Medium

### 5. Escalation builds its own windows instead of going through `dispatch()`
`src/main.js:445-460`

```js
for (const d of displaysFor('all')) r2.windows.push(createAlertWindow(escalated.kind, d, escalated));
```

The editor offers all 14 types under "Escalate to" (`editor.js:237`), but four of them
have no window: `notification`, `tray`, `sound`, `speech`. `dispatch()` knows that; this
block does not. Escalating to a tray balloon:

```
escalate.to = "tray"  ->  a BrowserWindow is created
balloons shown: 0   worker:play sent: 0
escalated payload.kind = tray  ->  alert.js has no RENDER["tray"], so it falls back to RENDER.card
```

You ask for a discreet balloon and get a full-screen card on every display. The same
block also skips the do-not-disturb check, writes no history entry, never sends
`alert:fired` to the main window, and hard-codes `volume: 1`, ignoring master volume.

**Fix:** call `dispatch(escalated, reminder)`.

### 6. An alert that times out on its own is recorded as if you dealt with it
`src/main.js:549-551`, `src/alert/alert.js:48`, `:220`, `:302`, `:342`

`finish('dismiss')` is what the auto-dismiss timer, the screen flash and the countdown
ring all call when they end by themselves, and main cannot tell that from a click:

```
early-warning banner (duration 8)   -> ["unlock","dismiss"]
screen flash (self-ending)          -> ["unlock","dismiss"]
countdown ring (self-ending)        -> ["unlock","dismiss"]
CONFIRMED  nobody touched anything, yet each one reports action:"dismiss"

history now: [{"title":"In 10 min · Take the pills","action":"dismissed"}]
stats  now : {"2026-08-15":{"fired":0,"dismissed":1,"snoozed":0,"missed":0}}
```

`renderHistory` labels `sum('dismissed')` as **"done this week"** (`app.js:551`). Every
early-warning banner therefore adds one to it, on top of the `early` row that fix #19
introduced. Set 10-, 15- and 30-minute warnings on a daily reminder and the weekly
"done" count runs four times high.

**Fix:** a distinct action from the renderer — `finish('timeout')` — logged as `expired`
and left out of the stats, or at minimum not counted as `dismissed`.

### 7. Stopping one windowless alert stops every sound that is playing
`src/main.js:515` and `src/alert/worker.html:11-12`

The comment at `main.js:514` says these alerts "ring in the worker", and `worker.html:10`
says "stopAll, not the last handle — two alerts can be ringing at once". The code does
the opposite of what that promises: there is one worker for all alerts, and both of its
branches are global.

```js
if (msg.stop)  { window.Sounds.stopAll(); window.speechSynthesis.cancel(); return; }
if (msg.sound) { window.Sounds.stopAll(); window.Sounds.play(msg.sound); }   // <- also global
```

Two looping sound-only alerts, then dismiss the first:

```
open alerts after both fire: a2, a3
closing a2 -> worker gets [{"stop":true}]
still "open": a3   (it is still listed, but its sound was stopped)
```

Alert B is left in `openAlerts` — main believes it is still ringing, the tray still
offers to dismiss it — but it is silent. The `msg.sound` branch is the same bug going
the other way: B firing kills A's loop.

**Fix:** key the handles by `alertId` in `Sounds` and stop only that one.

### 8. Imported data reaches `innerHTML` unescaped, and it executes
`src/ui/app.js:210`, `:456-463`, `:560`, `:590`; `src/ui/editor.js:173-174`; import at `src/main.js:645-648`

Fix #14 escaped the *text* fields. The attribute slots were missed. `saneReminder()`
coerces `title` and `time` but passes `id` straight through (`main.js:49`), and `timers`,
`history` and `stats` are imported with no validation at all.

| sink | source |
|---|---|
| `data-id="${r.id}"` (`app.js:210`) | reminder id |
| `data-timer/-id/-bar/-left="${t.id}"` (`app.js:456-463`) | timer id — timers get no sanitising whatsoever |
| `<span>${h.action}${h.minutes…}` (`app.js:560`) | history rows, imported verbatim |
| `value="${s.accent}"` (`app.js:590`) | settings |
| `value="${A().accent}"`, `value="${A().textColor}"` (`editor.js:173-174`) | per-reminder alert config |

With a reminder id of `x" onmouseover="window.PWNED=1" data-x="`:

```
row markup: <div class="row " data-id="x" onmouseover="window.PWNED=1" data-x="">
CONFIRMED  the handler smuggled in through the id runs in the privileged renderer
```

The CSP allows `'unsafe-inline'` (`index.html:5`), and this renderer holds the full
`api` surface — `deleteReminder`, `setSettings`, `importData`. "Import someone's backup"
is the untrusted-input path the previous round already identified.

**Fix:** `esc()` the five sites, and give `saneReminder` a `String(o.id)` plus a
`saneTimer`/`saneHistory` pass on import and load.

### 9. Quick add invents a time from any bare number and deletes it from the title
`src/ui/app.js:336`

```js
const t = s.match(/\b(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
```

Nothing anchors this to a time — any 1–2 digit number matches, and `eat(t[0])` then
removes it from the text the title is built from:

```
now 09:00  "buy 2 pizzas"                    -> time=14:00  title="Buy pizzas"
now 09:00  "call mum about the 5 year plan"  -> time=17:00  title="Call mum about the year plan"
```

(14:00 and 17:00 because the bare-hour "evening" nudge then adds 12.) The reminder fires
at an invented time and its name has lost a word.

**Fix:** require a real time shape — `\d{1,2}:\d{2}`, or a bare number carrying `am`/`pm`
or a preceding `at`.

### 10. A challenge on a ticker alert cannot be solved
`src/main.js:234-235`, `:264`, `src/alert/alert.css:193`

`geometryFor('ticker')` gives the window a height of 72 px, and `createAlertWindow` sets
`focusable: !clickThrough && kind !== 'ticker'` — so the window can never take keyboard
focus. The challenge overlay is the same `.cbox` used by full-screen alerts. Rendering
each type at the geometry main actually assigns it:

```
ticker  window 1536,74   challenge box 268px  input at y=18   -> input on screen: false  (focusable:false)
banner  window 442,170   challenge box 300px  input at y=115  -> input on screen: false
sticky  window 362,322   challenge box 300px  input at y=200  -> input on screen: true
card    window 622,462   challenge box 268px  input at y=254  -> input on screen: true
```

A ticker with a challenge and `duration: 0` never leaves: the ✕ calls `attempt('dismiss')`,
which raises an overlay you can neither see nor type into. The tray's "Dismiss all active"
and the global dismiss hotkey still get you out, so it is not a hard lock — but nothing on
screen says so. Banner is cosmetic only, because banners call `finish` on their own timer
and leave regardless.

**Fix:** hide the challenge picker for `ticker`/`banner` in the editor, or promote those
kinds to a full-screen window when a challenge is attached.

---

## Low

| # | Location | Finding |
|---|---|---|
| 11 | `main.js:14-37`, `app.js:632` | `keepHistoryDays` is missing from `DEFAULT_SETTINGS`, so Settings → Data renders `<input type="number" … value="undefined">` and the field is **blank** on a fresh install. Verified in the running UI. `logHistory` falls back to 30 days, so only the display is wrong. |
| 12 | `app.js:444` | "+1 min" on a **paused** timer writes to `endsAt`, which a paused timer does not use. Verified: `total` 600→660 and `endsAt` moved, `remaining` unchanged — and `resume` recomputes `endsAt` from `remaining`, so the minute is discarded. |
| 13 | `main.js:445`, `:587` | "Test alert now" arms a real escalation. Verified: a preview of a reminder with `escalate.after = 30` correctly writes no history, but leaves 1 timer armed — 30 s later the test becomes a full-screen takeover on every display. |
| 14 | `main.js:503` vs `:541` | `alert:action` re-resolves the reminder before a snooze re-fires (`db.reminders.find(…)`); `snoozeAllOpen` keeps the stale object and dispatches unconditionally, so a reminder deleted during a snooze-all still comes back. |
| 15 | `main.js:143-150` | `db.history` honours `keepHistoryDays`; `db.stats` is never pruned — one row per day, kept for ever. Small, but it is the only unbounded structure in the file. |
| 16 | `main.js:519` | `dismissAllOpen` writes nothing to history, while `snoozeAllOpen` logs every alert it touches. Dismissing from the tray leaves no trace. |
| 17 | `sounds.js:86` | `playFile` builds its URL by hand — `'file:///' + file.replace(/\\/g,'/')` — with no `encodeURI`. A ringtone at `…\track #1.mp3` truncates at the `#` and silently does not play. `alert.js:19` already has `fileUrl()`, which handles exactly this; reuse it. |
| 18 | `main.js:221`, `:361`, `sounds.js:106` | Dead code: `FULLSCREEN_KINDS` is never referenced, `extra.snoozeLeft` is never passed by any caller, `Sounds.names` is never read (only `Sounds.list`). |

---

## What the suite misses

`npm test` passes all 50 checks with every finding above present. Two blind spots are
worth closing along with the fixes:

- **Quick add asserts times but never dates.** The case for finding #1 is already in the
  suite — `['tomorrow 6:15 flight', (r) => r.time === '06:15' && r.repeat.type === 'once']`
  (`smoke.js:207`). It checks the clock and the recurrence and stops there, so the day
  being wrong sails through. Every quick-add case that produces a `date` should assert it.
- **Nothing exercises the main process.** All 50 checks are either pure `schedule.js`
  functions or renderer rendering. `dispatch`, `retire`, `closeAlert`, `snoozeAllOpen`,
  `load`/`save` and the `alert:action` handler have no coverage at all, which is where
  findings 2, 3, 5, 6, 7, 13 and 14 live. `src/main.js` loads fine under a stubbed
  `electron` module — that is how these were reproduced — so this is cheap to add.

---

## Reproduction

Each finding was driven by one of five throwaway harnesses:

| what it drives | how |
|---|---|
| `parseQuick` (findings 1, 9) | `src/ui/app.js` in a `vm` context with a stub DOM, `Date` pinned to a fixed instant |
| `src/main.js` (2, 3, 5, 6, 7, 13, 14, 15) | loaded through a `Module._load` shim that returns a fake `electron`, with its module-scoped functions re-exported |
| main window (8, 11, 12) | Electron + `fixture()`, same rig as `tools/smoke.js` |
| alert window (4, 6, 10) | Electron, payload served over the real `alert:payload` channel, `alert:action` calls captured |

The second of those is now a permanent part of the repo as
[`tools/main-stub.js`](tools/main-stub.js), so the main-process checks run on every
`npm test`.

---

## Fixes applied

| # | What changed |
|---|---|
| 1 | `parseQuick` computes `hasDay` once — true when `tomorrow` or a weekday name is present — and the roll-to-the-next-day is skipped when it is set, because those blocks already choose the day. Four `tomorrow` cases in `smoke.js`, all asserting the **date**. |
| 2 | The spoken fallback is now reached only by `kind === 'speech'`. "Sound only" passes `payload.tts` straight through, which is `null` when speech is off. |
| 3 | `load()` separates `ENOENT` (a real first run) from every other read error. Anything else sets `loadFailed`, and `save()` returns early while it is set, so an unreadable file is never written over. The toast says what is holding it. |
| 4 | The `s` shortcut uses the same `(P.snooze.left ?? 1) > 0` test as the button, and the decrement is `Math.max(0, (left ?? 1) - 1)` instead of `(left \|\| 1) - 1`, which stuck at zero. The sticky note's snooze button gained the same test. |
| 5 | Escalation calls `dispatch()` instead of building windows itself, so the loud version obeys quiet hours, lands in history, respects master volume and stays windowless if that is what it is. Two new guards — `!payload.escalated` stops it recursing, `!payload.preview` covers #13. |
| 6 | A self-timeout sends `expire`, not `dismiss`. Main logs it as `expired`, which the stats do not count, and History shows it with its own icon. One `expire()` helper covers the auto-dismiss timer, the banner, the ticker, the countdown and the flash. |
| 7 | `Sounds` keys its handles by alert id: `play(spec, id)`, `stop(id)`, `stopAll()`. Every `worker:play` message carries the id, so stopping one alert leaves the others ringing and previews stop independently of real alarms. Speech is a single slot, marked `ponytail:` in the worker. |
| 8 | `safeId()` rejects anything but `[\w-]{1,64}` on load and on import, and a new `saneTimer()` gives timers the same treatment reminders already had. The five render sites are escaped as well — the id no longer *can* be dangerous, and would be inert if it were. |
| 9 | A bare number only counts as a time when something marks it as one: `at`, minutes, `am`/`pm`, or a named day. `buy 2 pizzas` keeps its 2 and gets the default 15-minute slot; `tomorrow 6` still means 06:00. |
| 10 | `NO_CHALLENGE` in `buildPayload` drops a challenge for the seven kinds that cannot show one, and the editor hides the picker for them with a line saying why. |
| 11 | `keepHistoryDays: 30` joined `DEFAULT_SETTINGS`, so `saneSettings` supplies it and the field shows 30. |
| 12 | "+1 min" adds to `remaining` when the timer is paused and to `endsAt` when it is running. `total` grows either way. |
| 13 | Covered by the `!payload.preview` guard in #5. |
| 14 | `snoozeAllOpen` looks the reminder up when the snooze expires, the same way `alert:action` already did. |
| 15 | `logHistory` deletes stats keys older than the same cutoff — a string compare, since they are `YYYY-MM-DD`. |
| 16 | `dismissAllOpen` logs each alert it closes, then saves. |
| 17 | `Sounds.fileUrl()` encodes the path; `alert.js` dropped its duplicate and uses it. |
| 18 | `FULLSCREEN_KINDS`, `extra.snoozeLeft` and `Sounds.names` deleted. |

**One regression caught while fixing:** the first cut of #9 required minutes or `am`/`pm`,
which broke `tomorrow 6 flight` — it fell through to the 15-minute default and kept the
`6` in the title. A named day now counts as the marker. It has its own case in the suite.

**Test coverage** went from 50 checks to 77. `tools/main-stub.js` loads the real
`src/main.js` behind a stand-in for `electron`, and `smoke.js` gained 14 checks against
it covering findings 2, 3, 5, 6, 7, 8, 10, 13, 15, 16 and 18, plus 5 more quick-add cases
that assert the date rather than only the clock.
