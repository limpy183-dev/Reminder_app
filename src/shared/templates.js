/* Alert kinds, visual templates and challenge metadata.
   Loaded as a plain script by both the editor and the alert window. */
(() => {
  const KINDS = [
    { id: 'alarmclock',   name: 'Alarm screen',        icon: '⏰', desc: 'Full-screen One UI alarm with the live clock, snooze and dismiss.' },
    { id: 'fullscreen',   name: 'Full-screen media',   icon: '🖼️', desc: 'Your image, GIF or video fills the screen behind the message.' },
    { id: 'card',         name: 'Floating card',       icon: '🪟', desc: 'A centred card over a dimmed desktop. The everyday choice.' },
    { id: 'banner',       name: 'Corner banner',       icon: '🔔', desc: 'Slides into a screen corner, disappears on its own.' },
    { id: 'notification', name: 'Windows notification',icon: '💬', desc: 'Native Windows 11 toast in the Action Center, with repeats.' },
    { id: 'ticker',       name: 'Screen ticker',       icon: '📰', desc: 'A strip across the top of the screen scrolling your text.' },
    { id: 'sticky',       name: 'Sticky note',         icon: '🗒️', desc: 'Parks on the desktop and stays there until you deal with it.' },
    { id: 'takeover',     name: 'Takeover',            icon: '🛑', desc: 'Locks every display until the challenge is solved. The nuclear option.' },
    { id: 'countdown',    name: 'Countdown ring',      icon: '⏳', desc: 'A ring counts down on screen, then the message lands.' },
    { id: 'matrix',       name: 'Terminal',            icon: '💻', desc: 'Typewriter text on a terminal, for the drama.' },
    { id: 'flash',        name: 'Screen flash',        icon: '⚡', desc: 'A quick colour pulse over the screen. No clicking needed.' },
    { id: 'speech',       name: 'Speak aloud',         icon: '🗣️', desc: 'Reads the reminder out loud. Nothing visual.' },
    { id: 'sound',        name: 'Sound only',          icon: '🎵', desc: 'Just the ringtone.' },
    { id: 'tray',         name: 'Tray balloon',        icon: '🫧', desc: 'The quietest option — a balloon from the tray icon.' },
  ];

  const T = (o) => ({
    accent: '#3e91f0', textColor: '#ffffff', font: 'Segoe UI Variable Display, Segoe UI, sans-serif',
    animation: 'fade', effect: 'none', dim: 0.55, blur: true, sound: 'builtin:chime', ...o,
  });

  const TEMPLATES = [
    // ---- cards
    T({ id: 'aurora', name: 'Aurora', kind: 'card', icon: '🌌', effect: 'bokeh', animation: 'zoom',
        background: 'linear-gradient(135deg,#1e3a8a 0%,#4c1d95 55%,#831843 100%)', accent: '#7aa8ff' }),
    T({ id: 'glass', name: 'Frosted glass', kind: 'card', icon: '🧊', animation: 'fade',
        background: 'rgba(28,28,34,.72)', accent: '#9ecbff', blur: true }),
    T({ id: 'neon', name: 'Neon', kind: 'card', icon: '🌃', effect: 'scan', animation: 'slide',
        background: 'linear-gradient(160deg,#05010f,#12002b 60%,#2b0033)', accent: '#00f5d4', font: 'Bahnschrift, Segoe UI, sans-serif' }),
    T({ id: 'confetti', name: 'Celebrate', kind: 'card', icon: '🎉', effect: 'confetti', animation: 'drop',
        background: 'linear-gradient(135deg,#ff9a3c,#ff4d80 60%,#a239ea)', accent: '#ffe066', sound: 'builtin:arpeggio' }),
    T({ id: 'meds', name: 'Medication', kind: 'card', icon: '💊', animation: 'zoom',
        background: 'linear-gradient(140deg,#0f766e,#155e75)', accent: '#5eead4', sound: 'builtin:marimba' }),
    T({ id: 'water', name: 'Hydrate', kind: 'card', icon: '💧', effect: 'rain', animation: 'slide',
        background: 'linear-gradient(160deg,#0b3b60,#0e7490 70%,#22d3ee)', accent: '#a5f3fc', sound: 'builtin:drip' }),
    T({ id: 'gym', name: 'Move', kind: 'card', icon: '🏋️', animation: 'drop',
        background: 'linear-gradient(135deg,#111827,#7f1d1d)', accent: '#f87171', font: 'Impact, Bahnschrift, sans-serif', sound: 'builtin:urgent' }),
    T({ id: 'love', name: 'Sweetheart', kind: 'card', icon: '💗', effect: 'confetti', animation: 'zoom',
        background: 'linear-gradient(140deg,#ff8fab,#c9184a)', accent: '#ffe5ec', sound: 'builtin:gentle' }),
    T({ id: 'retro', name: '8-bit', kind: 'card', icon: '👾', animation: 'none',
        background: '#0b0b2b', accent: '#39ff14', font: 'Consolas, monospace', sound: 'builtin:digital' }),

    // ---- alarm screens
    T({ id: 'sunrise', name: 'Sunrise', kind: 'alarmclock', icon: '🌅', animation: 'fade',
        background: 'linear-gradient(180deg,#0b1026 0%,#3b1f4e 45%,#f9844a 100%)', accent: '#ffd166', sound: 'builtin:gentle' }),
    T({ id: 'midnight', name: 'Midnight', kind: 'alarmclock', icon: '🌙', effect: 'stars',
        background: 'radial-gradient(120% 90% at 50% 0%,#0a1c3d,#000 70%)', accent: '#8ab4ff', sound: 'builtin:bell' }),
    T({ id: 'oneui', name: 'One UI', kind: 'alarmclock', icon: '📱', animation: 'fade',
        background: 'linear-gradient(180deg,#000 0%,#0b1a2e 100%)', accent: '#3e91f0', sound: 'builtin:classic' }),
    T({ id: 'zenbowl', name: 'Zen', kind: 'alarmclock', icon: '🧘', animation: 'fade',
        background: 'linear-gradient(160deg,#0f2027,#203a43,#2c5364)', accent: '#a7f3d0', sound: 'builtin:zen' }),

    // ---- media
    T({ id: 'cinema', name: 'Cinema', kind: 'fullscreen', icon: '🎬', animation: 'fade', dim: 0.35,
        background: '#000', accent: '#ffffff', font: 'Georgia, serif' }),
    T({ id: 'polaroid', name: 'Polaroid', kind: 'fullscreen', icon: '📸', animation: 'drop', dim: 0.7,
        background: '#1a1a1a', accent: '#ffffff' }),
    T({ id: 'billboard', name: 'Billboard', kind: 'fullscreen', icon: '🪧', animation: 'zoom', dim: 0.25,
        background: '#000', accent: '#ffe066', font: 'Impact, Bahnschrift, sans-serif' }),

    // ---- banners / notes / strips
    T({ id: 'toast', name: 'Quiet toast', kind: 'banner', icon: '🔕', animation: 'slide',
        background: 'rgba(26,26,30,.94)', accent: '#3e91f0', sound: 'builtin:tick' }),
    T({ id: 'mint', name: 'Mint banner', kind: 'banner', icon: '🍃', animation: 'slide',
        background: 'linear-gradient(120deg,#064e3b,#059669)', accent: '#a7f3d0', sound: 'builtin:marimba' }),
    T({ id: 'paper', name: 'Paper note', kind: 'sticky', icon: '📝', animation: 'drop',
        background: 'linear-gradient(180deg,#fff9c4,#ffe082)', accent: '#8d6e63', textColor: '#3e2723',
        font: 'Segoe Print, Comic Sans MS, cursive', sound: 'builtin:tick' }),
    T({ id: 'postit-blue', name: 'Blue note', kind: 'sticky', icon: '🗒️', animation: 'drop',
        background: 'linear-gradient(180deg,#bbdefb,#90caf9)', accent: '#1565c0', textColor: '#0d2b45', sound: 'builtin:tick' }),
    T({ id: 'newsflash', name: 'Breaking news', kind: 'ticker', icon: '📺', animation: 'slide',
        background: 'linear-gradient(90deg,#7f1d1d,#dc2626)', accent: '#fff', font: 'Bahnschrift, sans-serif', sound: 'builtin:urgent' }),
    T({ id: 'stockstrip', name: 'Terminal strip', kind: 'ticker', icon: '📈', animation: 'slide',
        background: '#001b00', accent: '#39ff14', textColor: '#39ff14', font: 'Consolas, monospace', sound: 'builtin:digital' }),

    // ---- heavy hitters
    T({ id: 'redalert', name: 'Red alert', kind: 'takeover', icon: '🚨', effect: 'pulse', animation: 'zoom',
        background: 'radial-gradient(circle at 50% 50%,#7f1d1d,#160000 70%)', accent: '#ff3b30',
        font: 'Bahnschrift, sans-serif', sound: 'builtin:siren' }),
    T({ id: 'blackout', name: 'Blackout', kind: 'takeover', icon: '⬛', animation: 'fade',
        background: '#000', accent: '#ffffff', sound: 'builtin:classic' }),
    T({ id: 'terminal', name: 'Terminal', kind: 'matrix', icon: '💻', animation: 'none',
        background: '#000', accent: '#33ff66', textColor: '#33ff66', font: 'Consolas, monospace', sound: 'builtin:digital' }),
    T({ id: 'pomodoro', name: 'Pomodoro', kind: 'countdown', icon: '🍅', animation: 'zoom',
        background: 'linear-gradient(150deg,#1a0000,#5b1111)', accent: '#ff6b6b', sound: 'builtin:bell' }),
    T({ id: 'focusring', name: 'Focus ring', kind: 'countdown', icon: '🎯', animation: 'fade',
        background: 'linear-gradient(150deg,#04202b,#0b3b47)', accent: '#22d3ee', sound: 'builtin:pulse' }),
    T({ id: 'strobe', name: 'Strobe', kind: 'flash', icon: '⚡', animation: 'none',
        background: '#ffffff', accent: '#ffffff', sound: 'builtin:pulse' }),
  ];

  const CHALLENGES = [
    { id: 'none',     name: 'None',              icon: '—',  desc: 'One tap and it is gone.' },
    { id: 'type',     name: 'Type the phrase',   icon: '⌨️', desc: 'Retype a sentence exactly, no copy-paste.' },
    { id: 'math',     name: 'Solve maths',       icon: '➗', desc: 'Answer arithmetic problems.' },
    { id: 'memory',   name: 'Repeat the pattern',icon: '🧠', desc: 'Watch a colour sequence and repeat it.' },
    { id: 'hold',     name: 'Hold the button',   icon: '👆', desc: 'Keep the button pressed without letting go.' },
    { id: 'scramble', name: 'Unscramble',        icon: '🔤', desc: 'Put the shuffled letters back in order.' },
    { id: 'sequence', name: 'Whack the targets', icon: '🎯', desc: 'Click numbered targets in the right order.' },
    { id: 'wait',     name: 'Just wait',         icon: '⏱️', desc: 'The dismiss button unlocks after a delay.' },
  ];

  const ANIMATIONS = ['fade', 'zoom', 'slide', 'drop', 'flip', 'none'];
  const EFFECTS = ['none', 'confetti', 'stars', 'rain', 'bokeh', 'scan', 'pulse'];
  const FONTS = [
    'Segoe UI Variable Display, Segoe UI, sans-serif',
    'Bahnschrift, Segoe UI, sans-serif',
    'Georgia, serif',
    'Consolas, monospace',
    'Impact, Bahnschrift, sans-serif',
    'Segoe Print, Comic Sans MS, cursive',
    'Cambria, serif',
    'Segoe UI Emoji, Segoe UI, sans-serif',
  ];

  const CATEGORIES = [
    { id: 'general', name: 'General', icon: '📌', color: '#3e91f0' },
    { id: 'work', name: 'Work', icon: '💼', color: '#818cf8' },
    { id: 'health', name: 'Health', icon: '💊', color: '#34d399' },
    { id: 'fitness', name: 'Fitness', icon: '🏋️', color: '#f87171' },
    { id: 'home', name: 'Home', icon: '🏠', color: '#fbbf24' },
    { id: 'study', name: 'Study', icon: '📚', color: '#60a5fa' },
    { id: 'social', name: 'Social', icon: '💬', color: '#f472b6' },
    { id: 'money', name: 'Money', icon: '💰', color: '#4ade80' },
  ];

  window.Templates = {
    kinds: KINDS,
    list: TEMPLATES,
    challenges: CHALLENGES,
    animations: ANIMATIONS,
    effects: EFFECTS,
    fonts: FONTS,
    categories: CATEGORIES,
    byId: (id) => TEMPLATES.find((t) => t.id === id) || TEMPLATES[0],
    forKind: (kind) => TEMPLATES.filter((t) => t.kind === kind),
    kind: (id) => KINDS.find((k) => k.id === id) || KINDS[2],
    // template values become the starting point for a new alert config
    apply(templateId, alert = {}) {
      const t = window.Templates.byId(templateId);
      return {
        ...alert,
        kind: t.kind,
        template: t.id,
        accent: t.accent,
        background: t.background,
        textColor: t.textColor,
        font: t.font,
        animation: t.animation,
        effect: t.effect,
        dim: t.dim,
        blur: t.blur,
        sound: { ...(alert.sound || {}), enabled: alert.sound?.enabled ?? true, source: t.sound },
      };
    },
  };
})();
