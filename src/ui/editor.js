'use strict';
/* The reminder editor sheet. Everything about a reminder — when it fires, what
   it looks like when it does, and what it takes to make it stop — lives here. */

let E = null;         // working copy
let isNew = false;
let addingCat = false;

/* "🎸 Guitar" -> {icon:'🎸', name:'Guitar'}; a plain name gets a default icon */
function parseCat(raw) {
  const s = raw.trim();
  if (!s) return null;
  const m = s.match(/^(\p{Extended_Pictographic}️?(?:‍\p{Extended_Pictographic}️?)*)\s*(.*)$/u);
  const icon = m ? m[1] : '🏷️';
  const name = ((m ? m[2] : s) || 'Custom').slice(0, 24);
  const palette = ['#3e91f0', '#818cf8', '#34d399', '#f87171', '#fbbf24', '#60a5fa', '#f472b6', '#4ade80'];
  const id = 'c' + Date.now().toString(36);
  return { id, name, icon, color: palette[allCats().length % palette.length], custom: true };
}

async function addCat(raw) {
  const c = parseCat(raw);
  if (!c) return;
  const list = [...(S.settings.customCategories || []), c];
  S.settings.customCategories = list;   // local first — save()'s refresh is async
  await save({ customCategories: list });
  E.category = c.id;
  addingCat = false;
  paintEditor();
}

async function delCat(id) {
  const list = (S.settings.customCategories || []).filter((c) => c.id !== id);
  S.settings.customCategories = list;
  await save({ customCategories: list });
  if (E.category === id) E.category = 'general';
  paintEditor();
}

function openEditor(reminder) {
  isNew = !reminder;
  E = reminder ? JSON.parse(JSON.stringify(reminder)) : newReminder();
  E.alert = E.alert || window.Templates.apply('aurora', {});
  E.repeat = E.repeat || { type: 'once' };
  E.challenge = E.challenge || { type: 'none', difficulty: 'medium' };
  E.snooze = E.snooze || { enabled: true, minutes: 5, max: 3 };
  paintEditor();
}

function closeEditor() {
  document.getElementById('sheet-host').innerHTML = '';
}

const A = () => E.alert;

function paintEditor(keepScroll = true) {
  const host = document.getElementById('sheet-host');
  const prev = host.querySelector('.body')?.scrollTop || 0;
  const kind = A().kind || 'card';
  const templates = window.Templates.forKind(kind);
  const visual = !['notification', 'sound', 'speech', 'tray', 'flash'].includes(kind);
  // a challenge needs a window big enough to hold it and able to take focus — a
  // 72px ticker, a self-closing banner and the windowless kinds have neither
  const canChallenge = !['ticker', 'banner', 'flash', 'notification', 'sound', 'speech', 'tray'].includes(kind);
  const [hh, mm] = E.time.split(':').map(Number);
  const h12 = hh % 12 || 12;

  const fresh = !host.querySelector('.sheet');
  host.innerHTML = `<div class="sheet${fresh ? ' in' : ''}">
    <header>
      <button class="subtle" id="ed-cancel">Cancel</button>
      <div class="h1">${isNew ? 'New reminder' : 'Edit reminder'}</div>
      <button id="ed-test" class="subtle">Test</button>
      <button id="ed-save">Save</button>
    </header>
    <div class="body">

      <div class="timepick">
        <input id="ed-h" type="number" min="${S.settings.clock24h ? 0 : 1}" max="${S.settings.clock24h ? 23 : 12}" value="${S.settings.clock24h ? hh : h12}" />
        <span class="colon">:</span>
        <input id="ed-m" type="number" min="0" max="59" value="${String(mm).padStart(2, '0')}" />
        ${S.settings.clock24h ? '' : `<div class="ampm">
          <button class="${hh < 12 ? 'on' : ''}" data-ap="am">AM</button>
          <button class="${hh >= 12 ? 'on' : ''}" data-ap="pm">PM</button></div>`}
      </div>
      <div class="chiprow" style="justify-content:center">
        ${[-60, -15, -5, 5, 15, 60].map((d) => `<button class="chip" data-nudge="${d}">${d > 0 ? '+' : ''}${d}m</button>`).join('')}
      </div>

      <div class="section"><h3>Repeat</h3>
        <div class="chiprow" style="padding:0 0 10px">
          ${[['once', 'Once'], ['daily', 'Every day'], ['weekdays', 'Mon–Fri'], ['weekly', 'Certain days'],
             ['interval', 'Every N minutes'], ['monthly', 'Monthly'], ['yearly', 'Yearly']]
            .map(([k, n]) => `<button class="chip ${E.repeat.type === k ? 'on' : ''}" data-rep="${k}">${n}</button>`).join('')}
        </div>
        ${E.repeat.type === 'weekly' ? `<div class="field"><div class="daypills" style="width:100%">
          ${DAYS.map((d, i) => `<button class="${(E.repeat.days || []).includes(i) ? 'on' : ''}" data-day="${i}">${d}</button>`).join('')}
        </div></div>` : ''}
        ${E.repeat.type === 'once' ? `<div class="field"><label>Date</label><input type="date" data-e="date" value="${E.date || ''}" style="max-width:180px" /></div>` : ''}
        ${E.repeat.type === 'interval' ? `
          <div class="field"><label>Every<div class="desc">Counted from the time above — it will not fire before then</div></label>
            <input type="number" min="1" max="1440" data-rv="every" value="${E.repeat.every || 30}" style="max-width:100px" /><span>minutes</span></div>
          <div class="field"><label>Only between<div class="desc">Leave off to run around the clock</div></label>
            <div class="tgl ${E.repeat.window ? 'on' : ''}" data-window></div></div>
          ${E.repeat.window ? `<div class="field"><label>Hours</label>
            <input type="time" data-win="from" value="${E.repeat.window.from}" style="max-width:130px" />
            <input type="time" data-win="to" value="${E.repeat.window.to}" style="max-width:130px" /></div>` : ''}` : ''}
        ${E.repeat.type === 'monthly' ? `<div class="field"><label>Day of month<div class="desc">29–31 fall back to the last day in shorter months</div></label>
          <input type="number" min="1" max="31" data-rv="day" value="${E.repeat.day || 1}" style="max-width:100px" /></div>` : ''}
        ${E.repeat.type === 'yearly' ? `<div class="field"><label>Day / month</label>
          <input type="number" min="1" max="31" data-rv="day" value="${E.repeat.day || 1}" style="max-width:90px" />
          <input type="number" min="1" max="12" data-rv="month" value="${E.repeat.month || 1}" style="max-width:90px" /></div>` : ''}
        ${E.repeat.type !== 'once' ? `<div class="field"><label>Stop repeating after<div class="desc">Optional end date</div></label>
          <input type="date" data-rv="until" value="${E.repeat.until || ''}" style="max-width:180px" /></div>` : ''}
      </div>

      <div class="section"><h3>What and where</h3>
        <div class="field"><label>Name</label><input type="text" data-e="title" value="${esc(E.title)}" placeholder="Take the medication" /></div>
        <div class="field col"><label>Note</label><textarea data-e="note" placeholder="Shown in the alert">${esc(E.note || '')}</textarea></div>
        <div class="field col"><label>Category</label>
          <div class="chiprow" style="padding:0">
            ${allCats().map((c) => `<button class="chip ${(E.category || 'general') === c.id ? 'on' : ''}" data-cat2="${esc(c.id)}">${esc(c.icon)} ${esc(c.name)}${addingCat && c.custom ? ' <span data-delcat="' + esc(c.id) + '">&times;</span>' : ''}</button>`).join('')}
            <button class="chip ${addingCat ? 'on' : ''}" id="ed-addcat">+ New</button>
          </div>
          ${addingCat ? `<input type="text" id="ed-newcat" placeholder="🎸 Guitar — emoji then name, Enter to add" />` : ''}
        </div>
        <div class="field col"><label>Early warnings<div class="desc">Quiet banners before the real thing</div></label>
          <div class="chiprow" style="padding:0">
            ${[1, 5, 10, 15, 30, 60].map((m) => `<button class="chip ${(E.preAlerts || []).includes(m) ? 'on' : ''}" data-pre="${m}">${m} min before</button>`).join('')}
          </div>
        </div>
      </div>

      <div class="section"><h3>Alert type</h3>
        <div class="grid2">
          ${window.Templates.kinds.map((k) => `<button class="pick ${kind === k.id ? 'on' : ''}" data-kind="${k.id}">
            <div class="i">${k.icon}</div><div class="n">${k.name}</div><div class="d">${k.desc}</div></button>`).join('')}
        </div>
      </div>

      ${templates.length ? `<div class="section"><h3>Template</h3>
        <div class="grid3">
          ${templates.map((t) => `<button class="tplcard ${A().template === t.id ? 'on' : ''}" data-tpl="${t.id}">
            <div class="prev" style="background:${t.background};color:${t.textColor}">${t.icon}</div>
            <div class="n">${t.name}</div></button>`).join('')}
        </div>
      </div>` : ''}

      <div class="section"><h3>Alert content</h3>
        <div class="field"><label>Headline<div class="desc">Blank uses the reminder name</div></label>
          <input type="text" data-a="title" value="${esc(A().title || '')}" placeholder="${esc(E.title || 'Reminder')}" /></div>
        <div class="field col"><label>Body text</label><textarea data-a="message" placeholder="${esc(E.note || '')}">${esc(A().message || '')}</textarea></div>
        <div class="field"><label>Icon / emoji</label><input type="text" data-a="icon" value="${esc(A().icon || '')}" placeholder="🔔" style="max-width:100px" /></div>
        <div class="field col"><label>Checklist<div class="desc">One item per line, shown as tick boxes</div></label>
          <textarea data-checklist placeholder="Wallet&#10;Keys&#10;Charger">${esc((A().checklist || []).join('\n'))}</textarea></div>
        ${A().checklist?.length ? `<div class="field"><label>Must tick everything before dismissing</label>
          <div class="tgl ${A().requireChecklist ? 'on' : ''}" data-ab="requireChecklist"></div></div>` : ''}
      </div>

      ${visual ? `<div class="section"><h3>Image, GIF or video</h3>
        <div class="field"><label>Media file<div class="desc">${A().media ? esc(A().media) : 'PNG, JPG, GIF, WebP, MP4, WebM'}</div></label>
          <button class="chip" id="pickmedia">Choose…</button>
          ${A().media ? '<button class="chip" id="clearmedia">Remove</button>' : ''}</div>
        ${A().media ? `
          <div class="field"><label>Fit</label>
            <select data-a="mediaFit">${['cover', 'contain', 'fill'].map((f) => `<option ${A().mediaFit === f ? 'selected' : ''}>${f}</option>`).join('')}</select></div>
          <div class="field"><label>Mute video</label><div class="tgl ${A().muteVideo !== false ? 'on' : ''}" data-ab="muteVideo"></div></div>
          <div class="field"><label>Darken behind text<div class="desc">${Math.round((A().dim ?? .55) * 100)}%</div></label>
            <input type="range" min="0" max="1" step="0.05" data-an="dim" value="${A().dim ?? .55}" style="max-width:180px" /></div>` : ''}
      </div>

      <div class="section"><h3>Look</h3>
        <div class="field"><label>Background<div class="desc">Any CSS colour or gradient</div></label>
          <input type="text" data-a="background" value="${esc(A().background || '')}" placeholder="linear-gradient(135deg,#1e3a8a,#831843)" /></div>
        <div class="row2" style="gap:8px">
          <div class="field"><label>Accent</label><input type="color" data-a="accent" value="${esc(A().accent || S.settings.accent)}" /></div>
          <div class="field"><label>Text</label><input type="color" data-a="textColor" value="${esc(A().textColor || '#ffffff')}" /></div>
        </div>
        <div class="field"><label>Font</label><select data-a="font">
          ${window.Templates.fonts.map((f) => `<option value="${f}" ${A().font === f ? 'selected' : ''}>${f.split(',')[0]}</option>`).join('')}</select></div>
        <div class="field"><label>Text size<div class="desc">${Math.round((A().fontSize || 1) * 100)}%</div></label>
          <input type="range" min="0.6" max="2" step="0.05" data-an="fontSize" value="${A().fontSize || 1}" style="max-width:180px" /></div>
        <div class="field"><label>Entrance</label><select data-a="animation">
          ${window.Templates.animations.map((x) => `<option ${A().animation === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div class="field"><label>Particle effect</label><select data-a="effect">
          ${window.Templates.effects.map((x) => `<option ${A().effect === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
        <div class="field"><label>Blur the background</label><div class="tgl ${A().blur ? 'on' : ''}" data-ab="blur"></div></div>
      </div>` : ''}

      <div class="section"><h3>Sound</h3>
        <div class="field"><label>Play a sound</label><div class="tgl ${A().sound?.enabled !== false ? 'on' : ''}" data-sb="enabled"></div></div>
        <div class="field"><label>Ringtone</label>
          <select data-ss="source">
            ${window.Sounds.list.map((x) => `<option value="${x.id}" ${A().sound?.source === x.id ? 'selected' : ''}>${x.name}</option>`).join('')}
            ${A().sound?.source && !A().sound.source.startsWith('builtin:') ? `<option value="${esc(A().sound.source)}" selected>${esc(A().sound.source.split(/[\\/]/).pop())}</option>` : ''}
          </select>
          <button class="chip" id="picksound">File…</button>
          <button class="chip" id="playsound">▶</button><button class="chip" id="stopsound">■</button>
        </div>
        <div class="field"><label>Volume<div class="desc">${Math.round((A().sound?.volume ?? 1) * 100)}%</div></label>
          <input type="range" min="0" max="1" step="0.05" data-sn="volume" value="${A().sound?.volume ?? 1}" style="max-width:180px" /></div>
        <div class="field"><label>Keep looping<div class="desc">Until you deal with it</div></label>
          <div class="tgl ${A().sound?.loop ? 'on' : ''}" data-sb="loop"></div></div>
        <div class="field"><label>Fade in gently</label><div class="tgl ${A().sound?.gradual ? 'on' : ''}" data-sb="gradual"></div></div>
      </div>

      <div class="section"><h3>Speak it aloud</h3>
        <div class="field"><label>Read the reminder out</label><div class="tgl ${A().tts?.enabled ? 'on' : ''}" data-tb="enabled"></div></div>
        ${A().tts?.enabled ? `
          <div class="field"><label>Words<div class="desc">Blank speaks the headline and body</div></label>
            <input type="text" data-tt="text" value="${esc(A().tts.text || '')}" placeholder="${esc(E.title)}" /></div>
          <div class="field"><label>Speed<div class="desc">${(A().tts.rate ?? 1).toFixed(2)}×</div></label>
            <input type="range" min="0.5" max="2" step="0.05" data-tn="rate" value="${A().tts.rate ?? 1}" style="max-width:180px" /></div>
          <div class="field"><label>Pitch</label><input type="range" min="0" max="2" step="0.1" data-tn="pitch" value="${A().tts.pitch ?? 1}" style="max-width:180px" /></div>
          <div class="field"><label>Say it</label><input type="number" min="1" max="10" data-tn="repeat" value="${A().tts.repeat ?? 1}" style="max-width:90px" /><span>times</span></div>
          <div class="field"><label>Preview</label><button class="chip" id="ttstest">🗣 Speak</button></div>` : ''}
      </div>

      <div class="section"><h3>Behaviour</h3>
        <div class="field"><label>Disappear on its own<div class="desc">Seconds. 0 means it waits for you</div></label>
          <input type="number" min="0" max="3600" data-an="duration" value="${A().duration || 0}" style="max-width:100px" /></div>
        ${kind === 'notification' ? `
          <div class="field"><label>Repeat the notification</label><input type="number" min="0" max="50" data-an="repeatCount" value="${A().repeatCount || 0}" style="max-width:90px" /><span>extra times</span></div>
          <div class="field"><label>Gap between repeats</label><input type="number" min="5" max="3600" data-an="notifyEvery" value="${A().notifyEvery || 60}" style="max-width:90px" /><span>seconds</span></div>
          <div class="field"><label>Stay in the Action Center</label><div class="tgl ${A().sticky ? 'on' : ''}" data-ab="sticky"></div></div>` : ''}
        ${kind === 'flash' ? `<div class="field"><label>Number of flashes</label><input type="number" min="1" max="10" data-an="flashes" value="${A().flashes || 3}" style="max-width:90px" /></div>` : ''}
        ${kind === 'ticker' ? `<div class="field"><label>Strip label</label><input type="text" data-a="tag" value="${esc(A().tag || '')}" placeholder="REMINDER" style="max-width:200px" /></div>` : ''}
        <div class="field"><label>Grab focus<div class="desc">Pulls attention away from whatever you are doing</div></label>
          <div class="tgl ${A().stealFocus !== false ? 'on' : ''}" data-ab="stealFocus"></div></div>
        <div class="field"><label>Ignore quiet hours<div class="desc">This one always comes through</div></label>
          <div class="tgl ${E.ignoreDnd ? 'on' : ''}" data-eb="ignoreDnd"></div></div>
        <div class="field"><label>Turn itself off once done<div class="desc">Good for one-off tasks on a repeating schedule</div></label>
          <div class="tgl ${E.oneShotDone ? 'on' : ''}" data-eb="oneShotDone"></div></div>
        <div class="field"><label>Escalate if ignored<div class="desc">Comes back louder after a while</div></label>
          <select data-esc-after>
            ${[[0, 'Never'], [30, 'After 30 s'], [60, 'After 1 min'], [120, 'After 2 min'], [300, 'After 5 min'], [600, 'After 10 min']]
              .map(([v, n]) => `<option value="${v}" ${(A().escalate?.after || 0) === v ? 'selected' : ''}>${n}</option>`).join('')}
          </select></div>
        ${A().escalate?.after ? `<div class="field"><label>Escalate to</label><select data-esc-to>
          ${window.Templates.kinds.map((k) => `<option value="${k.id}" ${A().escalate.to === k.id ? 'selected' : ''}>${k.icon} ${k.name}</option>`).join('')}
        </select></div>` : ''}
      </div>

      <div class="section"><h3>Challenge to dismiss</h3>
        ${canChallenge ? '' : `<div class="desc" style="padding:0 0 8px">
          A ${window.Templates.kind(kind).name.toLowerCase()} has nowhere to put a challenge, so it is ignored for this alert type.</div>`}
        ${canChallenge ? `<div class="grid2">
          ${window.Templates.challenges.map((c) => `<button class="pick ${E.challenge.type === c.id ? 'on' : ''}" data-ch="${c.id}">
            <div class="i">${c.icon}</div><div class="n">${c.name}</div><div class="d">${c.desc}</div></button>`).join('')}
        </div>` : ''}
        ${canChallenge && E.challenge.type !== 'none' ? `
          <div class="field" style="margin-top:10px"><label>Difficulty</label>
            <div class="chiprow" style="padding:0">
              ${['easy', 'medium', 'hard'].map((d) => `<button class="chip ${E.challenge.difficulty === d ? 'on' : ''}" data-diff="${d}">${d}</button>`).join('')}
            </div></div>
          ${E.challenge.type === 'type' ? `<div class="field col"><label>Phrase to type<div class="desc">Blank picks a random one</div></label>
            <textarea data-chv="phrase">${esc(E.challenge.phrase || '')}</textarea></div>` : ''}
          ${['hold', 'wait'].includes(E.challenge.type) ? `<div class="field"><label>Seconds</label>
            <input type="number" min="1" max="120" data-chn="seconds" value="${E.challenge.seconds || 7}" style="max-width:90px" /></div>` : ''}
          ${E.challenge.type === 'scramble' ? `<div class="field col"><label>Your own words<div class="desc">Comma separated, optional</div></label>
            <input type="text" data-chv="words" value="${esc((E.challenge.words || []).join(', '))}" /></div>` : ''}
          <div class="field"><label>Challenge blocks snoozing too<div class="desc">Otherwise snooze stays one click away</div></label>
            <div class="tgl ${E.challenge.blockSnooze ? 'on' : ''}" data-chb="blockSnooze"></div></div>` : ''}
      </div>

      <div class="section"><h3>Snooze</h3>
        <div class="field"><label>Allow snoozing</label><div class="tgl ${E.snooze.enabled ? 'on' : ''}" data-snb="enabled"></div></div>
        <div class="field"><label>Snooze length</label><input type="number" min="1" max="180" data-snn="minutes" value="${E.snooze.minutes}" style="max-width:90px" /><span>minutes</span></div>
        <div class="field"><label>Maximum snoozes<div class="desc">0 = unlimited</div></label>
          <input type="number" min="0" max="20" data-snn="max" value="${E.snooze.max ?? 3}" style="max-width:90px" /></div>
      </div>

      <div class="section">
        <div class="field" style="justify-content:center;gap:10px">
          <button class="chip" id="ed-test2">▶ Test this alert</button>
          ${isNew ? '' : '<button class="chip" id="ed-del" style="color:#ff6b6b">🗑 Delete</button>'}
        </div>
      </div>
      <div style="height:40px"></div>
    </div>
  </div>`;

  if (keepScroll) host.querySelector('.body').scrollTop = prev;
  wireEditor();
}

function wireEditor() {
  const q = (s) => document.querySelector(s);
  const qq = (s) => [...document.querySelectorAll(s)];
  const repaint = () => paintEditor();

  /* time */
  const setTime = () => {
    let h = +q('#ed-h').value || 0;
    const m = Math.min(59, Math.max(0, +q('#ed-m').value || 0));
    if (!S.settings.clock24h) {
      const pm = q('[data-ap="pm"]')?.classList.contains('on');
      h = (h % 12) + (pm ? 12 : 0);
    }
    E.time = `${String(Math.min(23, h)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };
  q('#ed-h').oninput = setTime;
  q('#ed-m').oninput = setTime;
  qq('[data-ap]').forEach((b) => b.onclick = () => {
    qq('[data-ap]').forEach((x) => x.classList.toggle('on', x === b));
    setTime();
  });
  qq('[data-nudge]').forEach((b) => b.onclick = () => {
    const [h, m] = E.time.split(':').map(Number);
    const t = (h * 60 + m + +b.dataset.nudge + 1440) % 1440;
    E.time = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    repaint();
  });

  /* repeat */
  qq('[data-rep]').forEach((b) => b.onclick = () => {
    const type = b.dataset.rep;
    E.repeat = { type, ...(type === 'weekly' ? { days: E.repeat.days || [new Date().getDay()] } : {}),
      ...(type === 'interval' ? { every: E.repeat.every || 30 } : {}),
      ...(type === 'monthly' ? { day: E.repeat.day || 1 } : {}),
      ...(type === 'yearly' ? { day: E.repeat.day || 1, month: E.repeat.month || 1 } : {}) };
    repaint();
  });
  qq('[data-day]').forEach((b) => b.onclick = () => {
    const d = +b.dataset.day;
    const days = new Set(E.repeat.days || []);
    days.has(d) ? days.delete(d) : days.add(d);
    E.repeat.days = [...days].sort();
    repaint();
  });
  qq('[data-rv]').forEach((n) => n.onchange = () => {
    E.repeat[n.dataset.rv] = n.type === 'number' ? +n.value : n.value;
  });
  q('[data-window]') && (q('[data-window]').onclick = () => {
    E.repeat.window = E.repeat.window ? null : { from: '08:00', to: '22:00' };
    repaint();
  });
  qq('[data-win]').forEach((n) => n.onchange = () => { E.repeat.window[n.dataset.win] = n.value; });

  /* plain reminder fields */
  qq('[data-e]').forEach((n) => n.oninput = () => { E[n.dataset.e] = n.value; });
  qq('[data-eb]').forEach((n) => n.onclick = () => { E[n.dataset.eb] = !E[n.dataset.eb]; repaint(); });
  qq('[data-cat2]').forEach((b) => b.onclick = (e) => {
    const del = e.target.closest('[data-delcat]');
    if (del) return delCat(del.dataset.delcat);
    E.category = b.dataset.cat2;
    repaint();
  });
  q('#ed-addcat').onclick = () => { addingCat = !addingCat; paintEditor(); q('#ed-newcat')?.focus(); };
  q('#ed-newcat') && (q('#ed-newcat').onkeydown = (e) => { if (e.key === 'Enter') addCat(e.target.value); });
  qq('[data-pre]').forEach((b) => b.onclick = () => {
    const m = +b.dataset.pre;
    const set = new Set(E.preAlerts || []);
    set.has(m) ? set.delete(m) : set.add(m);
    E.preAlerts = [...set].sort((a, b2) => a - b2);
    repaint();
  });

  /* alert kind + template */
  qq('[data-kind]').forEach((b) => b.onclick = () => {
    const kind = b.dataset.kind;
    const first = window.Templates.forKind(kind)[0];
    E.alert = { ...E.alert, ...(first ? window.Templates.apply(first.id, E.alert) : {}), kind };
    repaint();
  });
  qq('[data-tpl]').forEach((b) => b.onclick = () => {
    E.alert = window.Templates.apply(b.dataset.tpl, E.alert);
    repaint();
  });

  /* alert fields */
  qq('[data-a]').forEach((n) => {
    const set = () => { A()[n.dataset.a] = n.value; };
    if (n.tagName === 'SELECT' || n.type === 'color') n.onchange = () => { set(); repaint(); };
    else n.oninput = set;
  });
  qq('[data-an]').forEach((n) => n.onchange = () => { A()[n.dataset.an] = +n.value; repaint(); });
  qq('[data-ab]').forEach((n) => n.onclick = () => { A()[n.dataset.ab] = !A()[n.dataset.ab]; repaint(); });
  q('[data-checklist]') && (q('[data-checklist]').onchange = (e) => {
    A().checklist = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean);
    repaint();
  });

  /* media */
  q('#pickmedia') && (q('#pickmedia').onclick = async () => {
    const p = await api.pickFile('media');
    if (p) { A().media = p; repaint(); }
  });
  q('#clearmedia') && (q('#clearmedia').onclick = () => { A().media = null; repaint(); });

  /* sound */
  A().sound = A().sound || { enabled: true, source: 'builtin:chime' };
  qq('[data-sb]').forEach((n) => n.onclick = () => { A().sound[n.dataset.sb] = !A().sound[n.dataset.sb]; repaint(); });
  qq('[data-ss]').forEach((n) => n.onchange = () => { A().sound[n.dataset.ss] = n.value; });
  qq('[data-sn]').forEach((n) => n.onchange = () => { A().sound[n.dataset.sn] = +n.value; repaint(); });
  q('#picksound').onclick = async () => {
    const p = await api.pickFile('audio');
    if (p) { A().sound.source = p; repaint(); }
  };
  q('#playsound').onclick = () => api.previewSound({ ...A().sound, enabled: true });
  q('#stopsound').onclick = () => api.stopSound();

  /* speech */
  qq('[data-tb]').forEach((n) => n.onclick = () => {
    A().tts = { rate: 1, pitch: 1, repeat: 1, ...(A().tts || {}) };
    A().tts[n.dataset.tb] = !A().tts[n.dataset.tb];
    repaint();
  });
  qq('[data-tt]').forEach((n) => n.oninput = () => { A().tts[n.dataset.tt] = n.value; });
  qq('[data-tn]').forEach((n) => n.onchange = () => { A().tts[n.dataset.tn] = +n.value; repaint(); });
  q('#ttstest') && (q('#ttstest').onclick = () => api.previewTts({ ...A().tts, text: A().tts.text || `${E.title}. ${E.note || ''}` }));

  /* escalation */
  q('[data-esc-after]').onchange = (e) => {
    const after = +e.target.value;
    A().escalate = after ? { after, to: A().escalate?.to || 'takeover' } : null;
    repaint();
  };
  q('[data-esc-to]') && (q('[data-esc-to]').onchange = (e) => { A().escalate.to = e.target.value; });

  /* challenge */
  qq('[data-ch]').forEach((b) => b.onclick = () => {
    E.challenge = { ...E.challenge, type: b.dataset.ch, difficulty: E.challenge.difficulty || 'medium' };
    repaint();
  });
  qq('[data-diff]').forEach((b) => b.onclick = () => { E.challenge.difficulty = b.dataset.diff; repaint(); });
  qq('[data-chv]').forEach((n) => n.oninput = () => {
    E.challenge[n.dataset.chv] = n.dataset.chv === 'words' ? n.value.split(',').map((x) => x.trim()).filter(Boolean) : n.value;
  });
  qq('[data-chn]').forEach((n) => n.onchange = () => { E.challenge[n.dataset.chn] = +n.value; });
  qq('[data-chb]').forEach((n) => n.onclick = () => { E.challenge[n.dataset.chb] = !E.challenge[n.dataset.chb]; repaint(); });

  /* snooze */
  qq('[data-snb]').forEach((n) => n.onclick = () => { E.snooze[n.dataset.snb] = !E.snooze[n.dataset.snb]; repaint(); });
  qq('[data-snn]').forEach((n) => n.onchange = () => { E.snooze[n.dataset.snn] = +n.value; });

  /* header actions */
  q('#ed-cancel').onclick = closeEditor;
  const test = () => api.testReminder(finalise());
  q('#ed-test').onclick = test;
  q('#ed-test2').onclick = test;
  q('#ed-save').onclick = async () => {
    const r = finalise();
    if (!r.title) return toast('Give it a name first');
    await api.saveReminder(r);
    closeEditor();
    toast(isNew ? 'Reminder created' : 'Saved');
    refresh();
  };
  q('#ed-del') && (q('#ed-del').onclick = async () => {
    if (S.settings.confirmDelete && !confirm(`Delete “${E.title}”?`)) return;
    await api.deleteReminder(E.id);
    closeEditor();
    toast('Deleted');
    refresh();
  });

  document.onkeydown = (e) => {
    if (!document.querySelector('.sheet')) return;
    if (e.key === 'Escape') closeEditor();
    if (e.key === 'Enter' && e.ctrlKey) q('#ed-save').click();
  };
}

function finalise() {
  const r = JSON.parse(JSON.stringify(E));
  r.title = (r.title || '').trim() || 'Reminder';
  r.alert.title = (r.alert.title || '').trim() || r.title;
  r.alert.message = (r.alert.message || '').trim() || r.note || '';
  if (isNew) r.enabled = true;
  return r;
}
