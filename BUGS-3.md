# Bug report — Glorious Reminder (third pass)

Independent read of `src/` and `tools/` after the 28 fixes in [BUGS.md](BUGS.md) and the
18 in [BUGS-2.md](BUGS-2.md). 14 new findings, ordered by severity.

**Every finding above "Low" was reproduced by running the real code**, not inferred from
reading. Three harnesses were used, all built on what the repo already ships:

| what it drives | how |
|---|---|
| `src/shared/schedule.js` | plain `node`, `TZ` set to a zone that observes DST |
| `src/main.js` | the repo's own [`tools/main-stub.js`](tools/main-stub.js) under plain `node` |
| both renderers | Electron, same rig as [`tools/smoke.js`](tools/smoke.js), with a hostile `state:get` fixture |

Observed output is quoted under each finding. `npm test` is **green (77 checks) with all 14
present** — see [What the suite still misses](#what-the-suite-still-misses).

Nothing has been changed. This is a report only.

---

## High

### 1. A repeating reminder past its end date rewrites `data.json` once a second, for ever
`src/main.js:151`, `:187`, `:232`

`reschedule()` switches a reminder off when it has no next fire — but only if it repeats
`once`:

```js
r.nextFire = r.enabled ? computeNext(r, from || Date.now()) : null;
if (r.enabled && !r.nextFire && (r.repeat?.type === 'once')) r.enabled = false;
```

`computeNext` also returns `null` for a **repeating** reminder whose `until` date has gone
(`schedule.js:82`). That reminder stays `enabled` with `nextFire === null`, so every tick
walks into this and marks the pass dirty:

```js
if (r.nextFire == null) { reschedule(r, now); dirty = true; if (r.nextFire == null) continue; }
...
if (dirty) { save(); broadcast(); }
```

`save()` debounces by 400 ms and the tick is 1000 ms, so every tick lands its own write.
Real `tick()` against a daily reminder with `until: '2026-08-01'`, still switched on,
called five times a second apart:

```
nextFire after ticks : null   enabled: true
alerts opened        : 0            <- correct, it does not fire
5 ticks, 1 s apart  ->  disk writes: 5
control, same reminder switched off ->  disk writes: 0
```

One full `JSON.stringify(db)` to disk **per second, indefinitely**, in the user's roaming
profile — so OneDrive and any backup agent churn with it — plus one `broadcast()` per
second. The renderer answers each broadcast with a full `refresh()` → `render()`, which
replaces `#view-reminders` wholesale. Driving that in the real UI:

```
before broadcast: activeElement = searchbox
after  broadcast: activeElement = BODY
```

So while such a reminder exists, the search box and the quick-add box lose the caret
roughly once a second and cannot be typed into. The 30-second repaint timer at
`app.js:692` already guards against exactly this (`!busy`); the broadcast path does not.

Getting into the state needs no exotic input: set "Stop repeating after" to any date, wait
for it to pass, and leave the reminder switched on — which is what the toggle showing "on"
invites you to do (see finding 8).

**Fix:** drop the `type === 'once'` condition — a reminder with no computable next fire is
finished whatever its repeat type. Optionally give `refresh()` the same `busy` guard the
30-second timer has.

### 2. Escalation hands a challenge to alert types that cannot show one
`src/main.js:388`, `:486-498`

`buildPayload` strips a challenge for the seven kinds that have nowhere to put one — that
was fix #10 of the previous round:

```js
challenge: r.challenge && r.challenge.type !== 'none' && !NO_CHALLENGE.includes(a.kind || 'card')
  ? r.challenge : null,
```

The escalation path then changes `kind` on an already-built payload and never re-runs that
test:

```js
dispatch({ ...payload, alertId: `a${++alertSeq}`, kind: esc.to || 'takeover', ... }, reminder);
```

Real `dispatch()` with a floating card that has a type-the-phrase challenge and escalates
to a ticker:

```
original  kind = card    challenge = {"type":"type","difficulty":"hard"}
escalated kind = ticker  challenge = {"type":"type","difficulty":"hard"}
rec.locked = true   duration = 0
```

`rec.locked` is what `win.on('close')` checks (`main.js:326`), so the window refuses to
close. Rendering that payload at the geometry main assigns a ticker:

```
challengeShown: true   inputTop: -21   windowH: 14   onScreen: false
actions sent to main: []
```

The overlay is up, the input is off-screen, and the window is created with
`focusable: false` (`main.js:295`) so it could not be typed into even if it were visible.
That is finding #10 of the previous round, reached through a door that round did not
close. Only the tray's "Dismiss all active" or the global hotkey gets you out.

The same block has the mirror-image bug: escalating **from** a stripped kind keeps the
`null`, so the loud version is a one-click dismissal —

```
original ticker challenge      = null
escalated takeover challenge   = null
```

— i.e. the "nuclear option" ends up softer than the alert that escalated into it.

**Fix:** re-evaluate the challenge against the new kind when escalating, e.g. build the
escalated payload with `buildPayload(reminder, { kind: esc.to, escalated: true })` rather
than spreading the old one, or apply the `NO_CHALLENGE` test again after the kind changes.

### 3. Imported data still reaches `innerHTML` unescaped — four confirmed sinks
`src/ui/app.js:219`, `:557`, `:559`, `:619-620`, `:633`; `src/ui/editor.js:99`, `:102`, `:106-114`, and every number field in the editor

Fix #8 of the previous round escaped the five sites it found and hardened reminder and
timer **ids**. The validation stops there: `saneReminder` coerces `id`, `title`, `time`,
`repeat`-is-an-object and `enabled` and passes everything else through (`main.js:51-61`),
`saneSettings` is a spread (`:75-80`), and `db.stats` is accepted whole on both load and
import (`:111`, `:703`) with no check on the values.

Driving the real UI with a fixture holding what an imported backup may contain:

| sink | source | result |
|---|---|---|
| `${r.preAlerts.join(', ')}` (`app.js:219`) | `reminders[].preAlerts` | `PWN_PRE fired: true` |
| `${S.stats?.[today]?.fired \|\| 0}` (`app.js:557`) | `stats` | `PWN_STATS fired: true` |
| `value="${s.dnd.from}"` (`app.js:619`) | `settings.dnd` | `PWN_DND fired: true` |
| `value="${s.hotkeys[k] \|\| ''}"` (`app.js:633`) | `settings.hotkeys` | `PWN_HK fired: true` |

```
history "fired today" tile:  <img src="x" onerror="window.PWN_STATS=1">
settings DnD "from" input :  <input type="time" data-dnd="from" value="">   <- element terminated early
```

The editor is the same story for every value the sanitiser does not touch. A reminder
carrying `repeat: { type:'interval', every:'30" onmouseover="…" x="' }`:

```html
<input type="number" min="1" max="1440" data-rv="every" value="30" onmouseover="window.PWN_EVERY=1" x="" style="max-width:100px">
```

The unescaped editor slots are `E.date` (`:99`), `repeat.every` (`:102`),
`repeat.window.from/to` (`:106-107`), `repeat.day` (`:109`), yearly `day`/`month`
(`:111-112`), `repeat.until` (`:114`), `dim` (`:169`), `fontSize` (`:182`),
`sound.volume` (`:201`), `duration` (`:221`), `repeatCount`/`notifyEvery` (`:223-224`),
`flashes` (`:226`), `challenge.seconds` (`:259`) and `snooze.minutes`/`max` (`:268`,
`:270`). `app.js` adds `masterVolume` (`:607`) and the four settings number fields
(`:603-604`, `:609`, `:639`).

The CSP allows `'unsafe-inline'` (`index.html:5`) and this renderer holds the whole `api`
surface, so anything that lands here can call `deleteReminder`, `setSettings` or
`importData`. "Import someone's backup" remains the untrusted path both earlier rounds
identified.

**Fix:** two layers, either alone is thin. Coerce on the way in — numbers through
`Number()`, dates and times against the patterns `saneReminder` already uses for `time`,
`stats` values through a numeric pass — and `esc()` the remaining interpolations. The
number fields are the cheap half: `value="${+x || 0}"` cannot carry markup.

---

## Medium

### 4. A snooze lives only in a `setTimeout` — quitting loses it, silently
`src/main.js:591-595`, `:542-546`

```js
closeAlert(alertId, true);
setTimeout(() => {
  const target = db.reminders.find((x) => x.id === payload.reminderId);
  ...
  if (target || payload.isTimer) dispatch(p, target || null);
}, mins * MIN);
```

Nothing about the pending snooze is written to `db`, and the reminder has already been
rescheduled to its next occurrence by the time the alert fired. Snoozing a 07:00 alarm for
ten minutes and then quitting — or a crash, a reboot, an update — drops it. Real
`alert:action` with a snooze, then `save(true)`:

```
history      : [{"at":…,"id":"r1","title":"Wake up","action":"snoozed","minutes":10}]
reminder keys: id,title,time,enabled,repeat,alert,snooze,nextFire,firedPre
nextFire     : 8/16/2026, 7:00:00 AM        <- tomorrow; today's alarm is gone
pending snooze anywhere on disk? false
openAlerts after snooze: 0
```

History says you snoozed it, so the trail contradicts what happens. For an alarm-clock
alarm this is the failure mode that matters most — the app's one job, dropped by a
restart. `pausedUntil` (`main.js:41`) has the same shape but far less at stake.

**Fix:** persist the snooze — a `snoozeUntil` on the reminder, or a small `db.snoozes`
array — and have `tick()` re-fire it, which also gives it the catch-up behaviour reminders
already have.

### 5. Daily and weekly reminders skip a day across the spring-forward DST boundary
`src/shared/schedule.js:76-79`, and `:94` for one-offs

The day walk steps by a fixed 24 hours of real time and then sets the clock:

```js
for (let i = 0; i <= 370; i++) {
  const t = atTime(from + i * DAY, r.time);
  if (t > from && days.includes(new Date(t).getDay())) { next = t; break; }
}
```

On the day the clocks go forward, the local day is 23 hours long, so `from + DAY` lands on
the day *after* the one intended whenever `from` is late enough in the evening. Reminders
reschedule at the moment they fire, so a 23:30 reminder reschedules from 23:30. Real
`computeNext`, `TZ=America/New_York`, from Sat 7 Mar 2026 23:30 (clocks go forward 02:00
on the 8th):

```
now        Sat Mar 07 2026 23:30:00 GMT-0500 (Eastern Standard Time)
daily      Mon Mar 09 2026 23:30:00 GMT-0400   <- Sunday the 8th never happens
weeklySun  Sun Mar 15 2026 23:30:00 GMT-0400   <- a whole week late
```

A daily reminder loses one occurrence; a weekly one set for that weekday loses seven days.
Autumn is safe — a 25-hour day leaves `from + DAY` on the same date, and the `t > from`
test pushes it forward correctly. `rollForward` (`:94`) computes tomorrow the same way and
has the same hole for one-offs.

**Fix:** walk calendar days, not milliseconds — `new Date(y, m, d + i)` then set the time —
so the local date advances by exactly one whatever the offset does.

### 6. "Must tick everything before dismissing" is ignored by takeover and sticky
`src/alert/alert.js:267-279`, `:245-265`

`card` and `fullscreen` disable the button until the list is done:

```js
if (P.requireChecklist && P.checklist?.length) acts.querySelector('.btn.primary').disabled = true;
```

`takeover` and `sticky` render the same checklist and the same primary button and never
run that line. Loading each kind with `requireChecklist: true` and three items:

```
card        checklist items=3  primary-disabled=true
fullscreen  checklist items=3  primary-disabled=true
takeover    checklist items=3  primary-disabled=false
sticky      checklist items=3  primary-disabled=false
```

The toggle sits in the editor for every kind that shows a checklist, and it silently does
nothing on the two that stay on screen longest — including the one sold as "the nuclear
option".

**Fix:** the disable belongs inside `checklist()`, which already knows `container` and is
the one place all four renderers pass through.

### 7. Quick add deletes "to", "on" and "at" from the middle of the title
`src/ui/app.js:367`

```js
const title = s.replace(/\b(at|on|every|remind me to|remind me|to)\b/g, ' ')...
```

The intent is to strip the scheduling words the parser consumed, but the pattern is global
and unanchored, so it eats those words wherever they appear. Real `parseQuick`:

```
"go to the gym"                     -> title="Go the gym"
"turn on the dishwasher"            -> title="Turn the dishwasher"
"water the plants on the balcony"   -> title="Water the plants the balcony"
"every day pay attention to posture"-> title="Pay attention posture"
"take out the bins at 8pm"          -> title="Take out the bins"     <- correct
```

Only the last one is what the rule is for: there, `at` introduced the time that was
actually parsed. The quick-add box is the front door of the app, and one reminder in three
comes out mildly mangled.

**Fix:** `eat()` already removes each token the parser consumed, including the `at` captured
by `t[1]`. Strip only the leading "remind me to"-style prefix here and leave the rest of the
sentence alone.

---

## Low

| # | Location | Finding |
|---|---|---|
| 8 | `main.js:151`, `app.js:210` | The cosmetic half of finding 1: a finished repeating series still shows its toggle **on**, sorted to the bottom with no time. Nothing tells you it will never fire again. |
| 9 | `main.js:793` | Tray menu says **"Snooze all active (5 min)"** but calls `snoozeAllOpen(db.settings.defaultSnooze \|\| 5)`. Change the default to 10 and the menu lies. Build the label from the setting. |
| 10 | `main.js:667`, `:840` | "Dismiss all active" — tray item and `Control+Alt+D` — closes locked alerts without asking the challenge (`closeAlert(id, true)` forces past `rec.locked`). Noted in passing by the previous round as the escape hatch for finding #10; worth stating plainly, because it makes every challenge one keystroke away from bypassed. |
| 11 | `app.js:648-651` | The `min=`/`max=` on the settings number inputs are advisory — Chromium only enforces them on form submission, and `settings:set` does not clamp. Confirmed: main received `{"defaultSnooze":0}`, `{"keepHistoryDays":0}`, `{"catchupMinutes":-5}`. Only `defaultSnooze: 0` bites (snooze-all re-fires instantly); the other two fall back through `\|\| 30` and `\|\| 0`. |
| 12 | `app.js:456-457` | `timerTick` is only cleared inside `renderTimer`. Navigate away from the Timer view with a timer running and the 250 ms interval keeps painting into a hidden section until you come back. |
| 13 | `app.js:441-453` | Every timer button sends `[...S.timers]` — the snapshot from the last refresh — as the whole new list. A timer that fired between that refresh and the click is written back with `running: true` and a past `endsAt`, so the next tick fires it a second time. Narrow race; the fix is to send the intent (`{id, action}`) rather than the list. |
| 14 | `main.js:500`, `preload.js:25`; `main.js:718`; `alert.css:54`, `:225` | Dead code: `alert:fired` is sent on every dispatch and `onAlertFired` is exposed, but no renderer subscribes; `win:action 'maximise'` has no control that reaches it (the title bar has minimise and close only); `.meta` and `.snoozebar` are unused CSS. |

---

## What the suite still misses

`npm test` passes all 77 checks with every finding above present.

- **`tick()` has no test at all.** The main-process section covers `dispatch`, `retire`,
  `closeAlert`, `load`/`save` and `alert:action`, but never calls `tick()` — which is where
  finding 1 lives, along with catch-up, the missed/fired split and the pre-alert grace
  window. `tools/main-stub.js` already exports it.
- **Escalation is tested for one kind pair only** (`card` → `tray`, `smoke.js:164`), which
  is exactly the pair that has no challenge on either side. A `card` → `ticker` case would
  have caught finding 2.
- **The schedule tests all run in one timezone and never cross a DST boundary.** Two cases
  with `TZ` pinned would cover finding 5; the maths is pure so they are cheap.
- **`requireChecklist` is never asserted.** `smoke.js:399` checks that the card renders two
  check items and hides the challenge, then stops before the flag that makes them
  compulsory.
- **The renderer fixture is friendly.** Every check runs against `tools/fixture.js`, whose
  values are all well-formed. One hostile fixture — the fields `saneReminder` and
  `saneSettings` do not touch — turns finding 3 from four probes into four assertions.
