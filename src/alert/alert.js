'use strict';
/* Renders one alert. Everything about how it looks and what it takes to make it
   go away comes from the payload the main process handed this window. */

let P = null;
let sound = null;
let solved = false;
let autoTimer = null;
const $ = (sel) => document.querySelector(sel);
// text, never HTML: the headline, body, emoji, ticker label and button captions
// are all free text from the editor or an imported backup
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fileUrl = window.Sounds.fileUrl;
const isVideo = (p) => /\.(mp4|webm|mkv|mov|avi)$/i.test(p || '');
// it ran out of time by itself — main logs that differently from a dismissal
const expire = () => finish('expire');

/* ------------------------------------------------------------------- init */

(async function init() {
  P = await window.api.alert.payload();
  if (!P) return;
  const tpl = window.Templates.byId(P.template);

  document.documentElement.style.setProperty('--accent', P.accent || tpl.accent);
  document.documentElement.style.setProperty('--text', P.textColor || tpl.textColor);
  document.documentElement.style.setProperty('--font', P.font || tpl.font);
  document.documentElement.style.setProperty('--scale', P.fontSize || 1);

  $('#bg').style.background = P.background || tpl.background || '#101014';
  $('#scrim').style.background = P.media
    ? `linear-gradient(to top, rgba(0,0,0,${0.15 + P.dim}) 0%, rgba(0,0,0,${P.dim * 0.5}) 60%, rgba(0,0,0,${P.dim * 0.7}) 100%)`
    : 'transparent';
  // the blur is only meaningful over media — blurring a flat gradient does nothing
  if (P.blur && P.media) $('#scrim').style.backdropFilter = 'blur(6px)';

  renderMedia(tpl);
  RENDER[P.kind] ? RENDER[P.kind](tpl) : RENDER.card(tpl);
  effects(P.effect || tpl.effect);

  sound = window.Sounds.play(P.sound);
  if (P.tts) setTimeout(() => window.Sounds.speak(P.tts.text ? P.tts : { ...P.tts, text: `${P.title}. ${P.message}` }), 400);

  if (P.duration > 0 && P.kind !== 'countdown') autoTimer = setTimeout(() => expire(), P.duration * 1000);
  requestAnimationFrame(() => document.body.classList.remove('boot'));
  keyboard();
})();

function renderMedia(tpl) {
  if (!P.media) return;
  const holder = $('#media');
  const node = isVideo(P.media) ? el('video') : el('img');
  node.src = fileUrl(P.media);
  node.style.objectFit = P.mediaFit || 'cover';
  if (node.tagName === 'VIDEO') {
    node.autoplay = true;
    node.loop = true;
    node.muted = P.muteVideo !== false;
    node.playsInline = true;
  }
  if (P.template === 'polaroid') {
    const frame = el('div', 'polaroid-frame anim a-drop');
    frame.appendChild(node);
    holder.appendChild(frame);
  } else {
    holder.appendChild(node);
  }
}

/* --------------------------------------------------------------- renderers */

const animClass = () => `anim a-${P.animation || 'fade'}`;

function actionRow(opts = {}) {
  const row = el('div', 'actions');
  if (opts.done !== false) {
    const b = el('button', 'btn primary', P.doneLabel || (P.isTimer ? 'Stop' : 'Done'));
    b.onclick = () => attempt('done');
    row.appendChild(b);
  }
  if (P.snooze?.enabled && (P.snooze.left ?? 1) > 0 && !P.isTimer) {
    const b = el('button', 'btn', `Snooze ${P.snooze.minutes}m`);
    b.onclick = () => attempt('snooze', P.snooze.minutes);
    row.appendChild(b);
    const more = el('button', 'btn ghost small', '⋯');
    more.title = 'Other snooze lengths';
    more.onclick = () => {
      more.remove();
      [1, 3, 10, 15, 30, 60].forEach((m) => {
        const x = el('button', 'btn ghost small', `${m}m`);
        x.onclick = () => attempt('snooze', m);
        row.appendChild(x);
      });
    };
    row.appendChild(more);
  }
  if (opts.dismiss !== false) {
    const b = el('button', 'btn ghost', 'Dismiss');
    b.onclick = () => attempt('dismiss');
    row.appendChild(b);
  }
  const open = el('button', 'btn ghost small', 'Open app');
  open.onclick = () => attempt('open-app'); // closes the alert, so it faces the challenge too
  row.appendChild(open);
  return row;
}

function checklist(container) {
  if (!P.checklist?.length) return null;
  const list = el('div', 'checklist');
  let doneCount = 0;
  P.checklist.forEach((text) => {
    const item = el('div', 'checkitem');
    item.appendChild(el('div', 'checkbox', '✓'));
    item.appendChild(el('div', '', text));
    item.onclick = () => {
      item.classList.toggle('done');
      doneCount = list.querySelectorAll('.done').length;
      const doneBtn = container.querySelector('.btn.primary');
      if (P.requireChecklist && doneBtn) doneBtn.disabled = doneCount < P.checklist.length;
    };
    list.appendChild(item);
  });
  return list;
}

const RENDER = {
  alarmclock() {
    const wrap = el('div', `alarm ${animClass()}`);
    const clock = el('div', 'clock');
    const date = el('div', 'date');
    const paint = () => {
      const d = new Date();
      const h24 = d.getHours();
      const h = P.clock24h ? String(h24).padStart(2, '0') : (h24 % 12 || 12);
      clock.innerHTML = `${h}:${String(d.getMinutes()).padStart(2, '0')}` +
        (P.clock24h ? '' : `<span class="ampm">${h24 < 12 ? 'AM' : 'PM'}</span>`);
      date.textContent = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    };
    paint();
    setInterval(paint, 1000);
    wrap.append(clock, date, el('div', 'label', P.title));
    if (P.message) wrap.appendChild(el('div', 'note', P.message));

    const acts = el('div', 'ring-actions');
    if (P.snooze?.enabled && (P.snooze.left ?? 1) > 0) {
      const sn = el('button', 'ring-btn');
      sn.append(el('div', 'circle', '💤'), el('span', '', `Snooze ${P.snooze.minutes} min`));
      sn.onclick = () => attempt('snooze', P.snooze.minutes);
      acts.appendChild(sn);
    }
    const stop = el('button', 'ring-btn stop');
    stop.append(el('div', 'circle', '⏹'), el('span', '', P.isTimer ? 'Stop' : 'Dismiss'));
    stop.onclick = () => attempt('done');
    acts.appendChild(stop);
    wrap.appendChild(acts);
    $('#root').appendChild(wrap);
  },

  card() {
    const wrap = el('div', 'card-wrap');
    const card = el('div', `card ${animClass()}`);
    const tpl = window.Templates.byId(P.template);
    if (!P.media) card.style.background = P.background || tpl.background;
    if (P.blur) card.style.backdropFilter = 'blur(26px)';
    card.appendChild(el('div', 'emoji', P.icon || tpl.icon || '🔔'));
    card.appendChild(el('div', 'title', P.title));
    if (P.message) card.appendChild(el('div', 'msg', P.message));
    const acts = actionRow();
    const list = checklist(card);
    if (list) card.appendChild(list);
    card.appendChild(acts);
    if (P.requireChecklist && P.checklist?.length) acts.querySelector('.btn.primary').disabled = true;
    wrap.appendChild(card);
    $('#root').appendChild(wrap);
    $('#bg').style.background = P.media ? 'transparent' : 'rgba(0,0,0,.45)';
    if (!P.media) $('#scrim').style.background = `rgba(0,0,0,${P.dim ?? 0.5})`;
  },

  fullscreen() {
    const centre = P.template === 'billboard' || P.align === 'center';
    const wrap = el('div', `hero ${centre ? 'center' : ''} ${animClass()}`);
    if (P.icon) wrap.appendChild(el('div', 'emoji', P.icon));
    wrap.appendChild(el('div', 'title', P.title));
    if (P.message) wrap.appendChild(el('div', 'msg', P.message));
    const list = checklist(wrap);
    if (list) wrap.appendChild(list);
    const acts = actionRow();
    wrap.appendChild(acts);
    if (P.requireChecklist && P.checklist?.length) acts.querySelector('.btn.primary').disabled = true;
    $('#root').appendChild(wrap);
  },

  banner() {
    const tpl = window.Templates.byId(P.template);
    const b = el('div', `banner ${animClass()}`);
    b.style.background = P.background || tpl.background;
    b.append(el('div', 'icon', P.icon || tpl.icon || '🔔'));
    const body = el('div', 'body');
    body.append(el('div', 't', P.title));
    if (P.message) body.append(el('div', 'm', P.message));
    b.appendChild(body);
    if (P.snooze?.enabled && (P.snooze.left ?? 1) > 0) {
      const s = el('button', 'btn small', `${P.snooze.minutes}m`);
      s.onclick = () => attempt('snooze', P.snooze.minutes);
      b.appendChild(s);
    }
    const x = el('button', 'x', '✕');
    x.onclick = () => attempt('dismiss');
    b.appendChild(x);
    body.onclick = () => attempt('open-app');
    const secs = P.duration || 10;
    const bar = el('div', 'progress');
    bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: secs * 1000, fill: 'forwards' });
    b.appendChild(bar);
    if (!P.duration) autoTimer = setTimeout(() => expire(), secs * 1000);
    $('#root').appendChild(b);
    $('#bg').style.background = 'transparent';
  },

  ticker() {
    const tpl = window.Templates.byId(P.template);
    const t = el('div', `ticker ${animClass()}`);
    t.style.background = P.background || tpl.background;
    t.append(el('div', 'tag', P.tag || 'REMINDER'));
    const scroll = el('div', 'scroll');
    const line = el('span', '', `${P.title}${P.message ? '  —  ' + P.message : ''}`);
    line.style.animationDuration = `${Math.max(12, (P.title + P.message).length / 4)}s`;
    scroll.appendChild(line);
    t.appendChild(scroll);
    const x = el('button', 'x', '✕');
    x.style.padding = '0 22px';
    x.onclick = () => attempt('dismiss');
    t.appendChild(x);
    $('#root').appendChild(t);
    if (P.duration) autoTimer = setTimeout(() => expire(), P.duration * 1000);
  },

  sticky() {
    const tpl = window.Templates.byId(P.template);
    const s = el('div', `sticky ${animClass()}`);
    s.style.background = P.background || tpl.background;
    s.append(el('div', 'grip', '• • •'), el('div', 't', P.title));
    if (P.message) s.append(el('div', 'm', P.message));
    const list = checklist(s);
    if (list) s.appendChild(list);
    const acts = el('div', 'actions');
    const done = el('button', 'btn primary small', 'Done');
    done.onclick = () => attempt('done');
    acts.appendChild(done);
    if (P.snooze?.enabled && (P.snooze.left ?? 1) > 0) {
      const sn = el('button', 'btn ghost small', `${P.snooze.minutes}m`);
      sn.onclick = () => attempt('snooze', P.snooze.minutes);
      acts.appendChild(sn);
    }
    s.appendChild(acts);
    $('#root').appendChild(s);
    $('#bg').style.background = 'transparent';
  },

  takeover() {
    const wrap = el('div', `takeover ${animClass()}`);
    wrap.appendChild(el('div', 'stripe'));
    if (P.escalated) wrap.appendChild(el('div', 'escalated-badge', 'Escalated — you ignored this'));
    wrap.appendChild(el('div', 'emoji', P.icon || '🛑'));
    wrap.appendChild(el('div', 'title', P.title));
    if (P.message) wrap.appendChild(el('div', 'msg', P.message));
    const list = checklist(wrap);
    if (list) wrap.appendChild(list);
    const acts = actionRow({ dismiss: false });
    wrap.appendChild(acts);
    $('#root').appendChild(wrap);
  },

  countdown() {
    const total = P.duration || 30;
    const wrap = el('div', `countdown ${animClass()}`);
    wrap.appendChild(el('div', 'title', P.title));
    if (P.message) wrap.appendChild(el('div', 'msg', P.message));
    const ring = el('div', 'ringwrap');
    ring.style.marginTop = '30px';
    const R = 140, C = 2 * Math.PI * R;
    ring.innerHTML = `<svg width="320" height="320">
      <circle cx="160" cy="160" r="${R}" stroke="rgba(255,255,255,.14)" stroke-width="14" fill="none"/>
      <circle id="arc" cx="160" cy="160" r="${R}" stroke="var(--accent)" stroke-width="14" fill="none"
        stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="0"/></svg>`;
    const num = el('div', 'num');
    ring.appendChild(num);
    wrap.appendChild(ring);
    wrap.appendChild(actionRow());
    $('#root').appendChild(wrap);
    const started = Date.now();
    const arc = ring.querySelector('#arc');
    const step = () => {
      const left = Math.max(0, total - (Date.now() - started) / 1000);
      num.textContent = left >= 60 ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : Math.ceil(left);
      arc.setAttribute('stroke-dashoffset', C * (1 - left / total));
      if (left <= 0) return expire();
      requestAnimationFrame(step);
    };
    step();
  },

  matrix() {
    const wrap = el('div', 'matrix');
    const pre = el('pre');
    wrap.appendChild(pre);
    const acts = actionRow();
    acts.style.opacity = 0;
    wrap.appendChild(acts);
    $('#root').appendChild(wrap);
    const now = new Date().toLocaleTimeString();
    const lines = [
      `C:\\reminders> notify --at ${now}`,
      '',
      `>> ${P.title}`,
      ...(P.message ? ['', P.message] : []),
      '',
      '_awaiting acknowledgement_',
    ].join('\n');
    let i = 0;
    const caret = '<span class="caret">&nbsp;</span>';
    const type = () => {
      pre.innerHTML = esc(lines.slice(0, i)) + caret;
      if (++i <= lines.length) setTimeout(type, 18);
      else acts.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, fill: 'forwards' });
    };
    type();
  },

  flash() {
    const times = P.flashes || 3;
    const colour = P.accent || '#fff';
    $('#bg').style.background = colour;
    const seq = [];
    for (let i = 0; i < times; i++) seq.push({ opacity: 0 }, { opacity: 0.85 }, { opacity: 0 });
    const anim = $('#bg').animate(seq, { duration: times * 480 });
    anim.onfinish = expire;
  },
};

/* ---------------------------------------------------------------- effects */

function effects(kind) {
  if (!kind || kind === 'none') return;
  if (kind === 'scan') {
    const s = el('div', 'layer');
    s.style.cssText = 'pointer-events:none;background:repeating-linear-gradient(0deg,rgba(255,255,255,.05) 0 2px,transparent 2px 4px);mix-blend-mode:overlay';
    document.body.appendChild(s);
    return;
  }
  if (kind === 'pulse') {
    $('#bg').animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.7)' }, { filter: 'brightness(1)' }],
      { duration: 1400, iterations: Infinity });
    return;
  }
  const c = $('#fx');
  const ctx = c.getContext('2d');
  const resize = () => { c.width = innerWidth; c.height = innerHeight; };
  resize();
  addEventListener('resize', resize);
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#fff';
  const COLORS = ['#ff6b6b', '#feca57', '#48dbfb', '#1dd1a1', '#f368e0', accent];
  const N = kind === 'stars' ? 120 : kind === 'rain' ? 90 : kind === 'bokeh' ? 26 : 140;
  const parts = Array.from({ length: N }, () => ({
    x: Math.random() * c.width,
    y: Math.random() * c.height,
    r: kind === 'bokeh' ? 30 + Math.random() * 90 : kind === 'stars' ? Math.random() * 1.7 + 0.4 : Math.random() * 6 + 3,
    vy: kind === 'rain' ? 6 + Math.random() * 9 : kind === 'confetti' ? 1.5 + Math.random() * 3.5 : 0.15 + Math.random() * 0.4,
    vx: kind === 'confetti' ? (Math.random() - 0.5) * 2 : kind === 'rain' ? 1.2 : (Math.random() - 0.5) * 0.3,
    a: Math.random() * Math.PI * 2,
    col: COLORS[(Math.random() * COLORS.length) | 0],
    tw: Math.random() * Math.PI * 2,
  }));
  const draw = () => {
    ctx.clearRect(0, 0, c.width, c.height);
    for (const p of parts) {
      p.y += p.vy; p.x += p.vx; p.a += 0.06; p.tw += 0.05;
      if (p.y > c.height + 40) { p.y = -30; p.x = Math.random() * c.width; }
      if (p.x > c.width + 40) p.x = -20;
      ctx.save();
      if (kind === 'confetti') {
        ctx.translate(p.x, p.y); ctx.rotate(p.a);
        ctx.fillStyle = p.col; ctx.globalAlpha = 0.9;
        ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      } else if (kind === 'rain') {
        ctx.strokeStyle = 'rgba(180,220,255,.5)'; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 2, p.y + 16); ctx.stroke();
      } else if (kind === 'stars') {
        ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.35 + Math.sin(p.tw) * 0.35;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
      } else {
        ctx.fillStyle = p.col; ctx.globalAlpha = 0.13;
        ctx.filter = 'blur(14px)';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
    requestAnimationFrame(draw);
  };
  draw();
}

/* -------------------------------------------------------------- finishing */

function attempt(action, value) {
  const c = P.challenge;
  const needs = c && !solved && (action !== 'snooze' || c.blockSnooze);
  if (needs) return showChallenge(() => finish(action, value));
  finish(action, value);
}

let finished = false;
function finish(action, value) {
  if (finished) return; // one action per alert — a double click is still one dismissal
  finished = true;
  clearTimeout(autoTimer);
  try { sound?.stop(); window.speechSynthesis?.cancel(); } catch {}
  window.api.alert.action(P.alertId, 'unlock');
  window.api.alert.action(P.alertId, action, value);
}

function keyboard() {
  addEventListener('keydown', (e) => {
    // hands off while a challenge is up — otherwise typing the phrase snoozes on
    // the first "s" and Enter restarts the challenge from round one
    if (!$('#challenge').classList.contains('hidden')) return;
    if (e.target.matches('input, textarea')) return;
    if (e.key === 'Escape' && P.kind !== 'takeover') attempt('dismiss');
    else if (e.key === 'Enter') attempt('done');
    // same test the snooze button uses — a shortcut must not outrank the snooze limit
    else if (e.key.toLowerCase() === 's' && P.snooze?.enabled && (P.snooze.left ?? 1) > 0) {
      attempt('snooze', P.snooze.minutes);
    }
  });
}

/* ------------------------------------------------------------- challenges */

const PHRASES = [
  'I am awake and I am getting up now',
  'Discipline is choosing what you want most over what you want now',
  'The task will not do itself and neither will future me',
  'Small steps every day beat big plans someday',
  'I said this mattered when I set this reminder',
];
const WORDS = ['reminder', 'discipline', 'schedule', 'momentum', 'attention', 'consistent', 'deliberate', 'threshold'];
const LEVEL = { easy: 0, medium: 1, hard: 2 };

function showChallenge(onSolved) {
  const box = $('#challenge');
  box.innerHTML = '';
  box.classList.remove('hidden');
  const c = P.challenge;
  const lvl = LEVEL[c.difficulty] ?? 1;
  // outside .cbox — the type/math/memory rounds wipe the box's innerHTML between rounds
  box.appendChild(el('div', 'challenge-title', P.title));
  const wrap = el('div', 'cbox anim a-zoom');
  box.appendChild(wrap);

  const done = () => {
    solved = true;
    box.classList.add('hidden');
    onSolved();
  };
  const escapeBack = () => {
    if (P.kind === 'takeover') return;
    const back = el('button', 'btn ghost small', 'Cancel');
    back.style.marginTop = '26px';
    back.onclick = () => box.classList.add('hidden');
    wrap.appendChild(back);
  };

  ({
    type: () => {
      const rounds = [1, 2, 3][lvl];
      let round = 0;
      const run = () => {
        wrap.innerHTML = '';
        const phrase = c.phrase || PHRASES[(Math.random() * PHRASES.length) | 0];
        wrap.append(
          el('h2', '', `Type it out to dismiss${rounds > 1 ? ` (${round + 1}/${rounds})` : ''}`),
          el('p', 'hint', 'Exactly as written. Pasting is disabled.'),
          el('div', 'phrase', phrase),
        );
        const input = el('input');
        input.type = 'text';
        input.autofocus = true;
        input.onpaste = (e) => e.preventDefault();
        input.oninput = () => {
          const ok = input.value.trim() === phrase;
          if (ok) { round++; round >= rounds ? done() : run(); }
        };
        wrap.appendChild(input);
        escapeBack();
        input.focus();
      };
      run();
    },

    math: () => {
      const total = [1, 3, 5][lvl];
      let n = 0;
      const run = () => {
        wrap.innerHTML = '';
        const max = [12, 30, 60][lvl];
        const a = 2 + ((Math.random() * max) | 0);
        const b = 2 + ((Math.random() * max) | 0);
        const ops = ['+', '−', '×']; // easy is addition only; harder levels use bigger numbers
        const op = lvl === 0 ? '+' : ops[(Math.random() * ops.length) | 0];
        const answer = op === '+' ? a + b : op === '−' ? a - b : a * b;
        wrap.append(
          el('h2', '', `Solve to dismiss (${n + 1}/${total})`),
          el('p', 'hint', 'No calculator. Probably.'),
          el('div', 'phrase', `${a} ${op} ${b} = ?`),
        );
        const input = el('input');
        input.type = 'text';
        input.inputMode = 'numeric';
        input.oninput = () => {
          if (input.value.trim() === String(answer)) { n++; n >= total ? done() : run(); }
          else if (input.value.length >= String(answer).length + 1) {
            input.classList.add('bad');
            setTimeout(() => { input.classList.remove('bad'); input.value = ''; }, 350);
          }
        };
        wrap.appendChild(input);
        const dots = el('div', 'progress-dots');
        for (let i = 0; i < total; i++) dots.appendChild(el('div', `dot ${i < n ? 'on' : ''}`));
        wrap.appendChild(dots);
        escapeBack();
        input.focus();
      };
      run();
    },

    memory: () => {
      const len = [3, 5, 7][lvl];
      const seq = Array.from({ length: len }, () => (Math.random() * 4) | 0);
      let i = 0;
      wrap.append(el('h2', '', 'Repeat the pattern'), el('p', 'hint', 'Watch, then tap it back.'));
      const pads = el('div', 'pads');
      const cols = ['#ff6b6b', '#feca57', '#48dbfb', '#1dd1a1'];
      const nodes = cols.map((col, idx) => {
        const p = el('button', 'pad');
        p.style.background = col;
        p.onclick = () => {
          if (playing) return;
          flash(idx);
          if (seq[i] === idx) {
            if (++i >= seq.length) return done();
          } else {
            i = 0;
            wrap.querySelector('.hint').textContent = 'Wrong — watch again.';
            setTimeout(play, 700);
          }
        };
        pads.appendChild(p);
        return p;
      });
      wrap.appendChild(pads);
      escapeBack();
      let playing = false;
      const flash = (idx, ms = 320) => {
        nodes[idx].classList.add('lit');
        setTimeout(() => nodes[idx].classList.remove('lit'), ms);
      };
      const play = () => {
        playing = true;
        seq.forEach((s, k) => setTimeout(() => {
          flash(s, 420);
          if (k === seq.length - 1) setTimeout(() => { playing = false; }, 480);
        }, 620 * k + 400));
      };
      play();
    },

    hold: () => {
      const secs = c.seconds || [3, 7, 15][lvl];
      wrap.append(el('h2', '', `Hold for ${secs} seconds`), el('p', 'hint', 'Let go and it starts over.'));
      const btn = el('button', 'holdbtn', 'HOLD');
      const fill = el('div', 'fill');
      btn.appendChild(fill);
      wrap.appendChild(btn);
      escapeBack();
      let start = 0, raf = null;
      const step = () => {
        const pct = Math.min(100, ((Date.now() - start) / (secs * 1000)) * 100);
        fill.style.height = pct + '%';
        if (pct >= 100) return done();
        raf = requestAnimationFrame(step);
      };
      btn.onmousedown = () => { start = Date.now(); step(); };
      const stop = () => { cancelAnimationFrame(raf); fill.style.height = '0%'; };
      btn.onmouseup = stop;
      btn.onmouseleave = stop;
    },

    scramble: () => {
      const total = [1, 2, 3][lvl];
      let n = 0;
      const run = () => {
        wrap.innerHTML = '';
        // the answer is compared lowercased, so a custom word like "Guitar" has to be too
        const pool = c.words?.length ? c.words : WORDS;
        const word = String(pool[(Math.random() * pool.length) | 0]).toLowerCase();
        const mixed = word.split('').sort(() => Math.random() - 0.5).join(' ');
        wrap.append(
          el('h2', '', `Unscramble (${n + 1}/${total})`),
          el('p', 'hint', 'Type the real word.'),
          el('div', 'phrase', mixed.toUpperCase()),
        );
        const input = el('input');
        input.type = 'text';
        input.oninput = () => {
          if (input.value.trim().toLowerCase() === word) { n++; n >= total ? done() : run(); }
        };
        wrap.appendChild(input);
        escapeBack();
        input.focus();
      };
      run();
    },

    sequence: () => {
      const count = [5, 8, 12][lvl];
      wrap.append(el('h2', '', 'Hit them in order'), el('p', 'hint', `1 through ${count}, no mistakes.`));
      const field = el('div', 'targets');
      wrap.appendChild(field);
      escapeBack();
      let next = 1;
      const place = () => {
        field.innerHTML = '';
        for (let i = 1; i <= count; i++) {
          const t = el('button', 'target', i);
          t.style.left = Math.random() * (field.clientWidth - 70) + 'px';
          t.style.top = Math.random() * (field.clientHeight - 70) + 'px';
          t.onclick = () => {
            if (+t.textContent !== next) { next = 1; return place(); }
            t.classList.add('hit');
            if (++next > count) done();
          };
          field.appendChild(t);
        }
      };
      setTimeout(place, 30);
    },

    wait: () => {
      const secs = c.seconds || [5, 15, 30][lvl];
      wrap.append(el('h2', '', 'Sit with it for a moment'), el('p', 'hint', 'The button unlocks shortly.'));
      const b = el('button', 'btn primary', `${secs}`);
      b.disabled = true;
      wrap.appendChild(b);
      escapeBack();
      let left = secs;
      const t = setInterval(() => {
        b.textContent = --left > 0 ? String(left) : 'Dismiss';
        if (left <= 0) { clearInterval(t); b.disabled = false; b.onclick = done; }
      }, 1000);
    },
  }[c.type] || done)();
}
