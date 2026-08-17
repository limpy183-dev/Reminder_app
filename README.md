# Reminders

A Windows 11 reminder app that looks like the Samsung Clock app and alerts you
however you want it to — from a quiet tray balloon to a full-screen takeover you
have to solve a maths problem to get rid of.

Runs offline. No accounts, no telemetry, one JSON file for all your data.

```bash
npm install
npm start
```

`npm test` runs the smoke test (scheduling maths, every screen, every alert type,
quick-add parsing). `npm run shots` re-renders the preview images in `shots/`.

## The app

Five tabs along the bottom, One UI style: **Reminders · Timer · Stopwatch ·
History · Settings**. Black background, large collapsing titles, pill toggles,
round FAB.

- **Quick add** — type `tomorrow 7:30 gym`, `in 20m tea`, or
  `every weekday 9am standup` and it parses time, date, weekday and recurrence.
- **Repeat** — once, daily, Mon–Fri, chosen weekdays, every N minutes (with an
  optional active-hours window), monthly, yearly, plus an end date and
  skip-this-one.
- **Early warnings** — quiet banners 1/5/10/15/30/60 min before the real alert.
- **Categories** with colours, search, per-row context menu (test, duplicate,
  skip next, delete).
- **Timers** keep running when the window is closed; **stopwatch** has laps.
- **History** logs every fire, dismiss, snooze and miss, with weekly stats.
- **Catch-up** — anything missed while the app was shut fires on next launch, if
  it is newer than the catch-up window you set.

## Alert types

| | | |
|---|---|---|
| ⏰ **Alarm screen** — full-screen live clock, One UI snooze/dismiss circles | 🖼️ **Full-screen media** — your image, GIF or video behind the text | 🪟 **Floating card** — centred card over a dimmed desktop |
| 🔔 **Corner banner** — slides in, times out on its own | 💬 **Windows notification** — real Win11 toast, with repeats | 📰 **Screen ticker** — marquee strip across the top of the screen |
| 🗒️ **Sticky note** — parks on the desktop, draggable, stays put | 🛑 **Takeover** — every display, no escape until the challenge is solved | ⏳ **Countdown ring** — a ring winds down on screen |
| 💻 **Terminal** — typewriter readout | ⚡ **Screen flash** — colour pulse, click-through | 🗣️ **Speak aloud** — text-to-speech |
| 🎵 **Sound only** | 🫧 **Tray balloon** — the quietest one | |

**28 templates** across those types — Aurora, Frosted glass, Neon, Celebrate,
Medication, Hydrate, Move, Sweetheart, 8-bit, Sunrise, Midnight, One UI, Zen,
Cinema, Polaroid, Billboard, Quiet toast, Mint, Paper note, Blue note, Breaking
news, Terminal strip, Red alert, Blackout, Pomodoro, Focus ring, Strobe.

Everything is editable per reminder: headline, body, emoji, media file and fit,
background (any CSS colour or gradient), accent, text colour, font, text size,
entrance animation, particle effect (confetti, stars, rain, bokeh, scanlines,
pulse), dim, blur, checklists, auto-dismiss, focus stealing, and **escalation** —
ignore it for 30 s and it comes back as a takeover.

**14 synthesised ringtones** (no audio files shipped) plus any MP3/WAV you point
it at, with volume, looping and gradual fade-in. Text-to-speech has rate, pitch
and repeat.

## Challenges

Make the alert hard to get rid of on purpose:

- **Type the phrase** — retype a sentence exactly, pasting disabled
- **Solve maths** — 1/3/5 problems
- **Repeat the pattern** — Simon-style colour sequence
- **Hold the button** — 3/7/15 s, let go and it resets
- **Unscramble** — your own word list if you like
- **Whack the targets** — click 1…N in order
- **Just wait** — the button unlocks after a delay

Each has easy/medium/hard, and can optionally block snoozing too.

## Settings

Start with Windows · start minimised · close/minimise to tray · theme (dark,
AMOLED, light) · accent colour · 24-hour clock · default and maximum snooze ·
which display alerts use · banner corner · master volume · gradual fade ·
catch-up window · quiet hours (silence or skip) · pause-all · global shortcuts
for quick add / snooze / dismiss · export and import · history retention.

## Notes

- Data lives in `%APPDATA%\glorious-reminder\data.json`. Settings → Data → Open
  shows you the folder.
- Windows toasts are most reliable from a packaged build (Windows ties toasts to
  a Start-menu shortcut). Every other alert type works identically in dev.
- `npm run icon` regenerates `assets/icon.png` and `icon.ico` from code.
