/* Synthesised ringtones — no audio files shipped. Shared by the alert window,
   the hidden worker and the settings previewer. Exposes window.Sounds. */
(() => {
  // [frequency, startSeconds, lengthSeconds, gain?]
  const P = {
    chime:    { wave: 'sine',     every: 3.0, notes: [[880, 0, .7], [1108, .10, .7], [1318, .22, 1.1]] },
    bell:     { wave: 'triangle', every: 2.4, notes: [[659, 0, 1.4, .9], [988, 0, 1.4, .35], [1318, .02, .9, .2]] },
    digital:  { wave: 'square',   every: 1.0, notes: [[1400, 0, .09, .5], [1400, .16, .09, .5], [1400, .32, .09, .5]] },
    marimba:  { wave: 'sine',     every: 2.2, notes: [[523, 0, .35], [659, .14, .35], [784, .28, .35], [1046, .42, .6]] },
    pulse:    { wave: 'sine',     every: .9,  notes: [[440, 0, .18, .6], [440, .30, .18, .35]] },
    siren:    { wave: 'sawtooth', every: 1.6, notes: [[600, 0, .4, .35], [900, .4, .4, .35], [600, .8, .4, .35], [900, 1.2, .4, .35]] },
    gentle:   { wave: 'sine',     every: 5.0, notes: [[392, 0, 2.2, .5], [523, .5, 2.0, .4], [659, 1.0, 1.8, .3]] },
    arpeggio: { wave: 'triangle', every: 2.6, notes: [[523, 0, .3], [659, .12, .3], [784, .24, .3], [1046, .36, .3], [784, .48, .3], [1046, .60, .8]] },
    tick:     { wave: 'square',   every: 1.0, notes: [[1200, 0, .04, .25]] },
    drip:     { wave: 'sine',     every: 1.8, notes: [[1600, 0, .12, .5], [900, .06, .18, .4]] },
    classic:  { wave: 'square',   every: 1.2, notes: [[880, 0, .12, .55], [880, .2, .12, .55], [880, .4, .12, .55], [880, .6, .12, .55]] },
    cosmic:   { wave: 'sine',     every: 4.0, notes: [[220, 0, 3, .5], [330, .3, 2.6, .3], [440, .6, 2.2, .25], [660, 1.2, 1.6, .18]] },
    zen:      { wave: 'sine',     every: 7.0, notes: [[288, 0, 5, .6], [432, .05, 4.5, .25]] },
    urgent:   { wave: 'sawtooth', every: .7,  notes: [[1046, 0, .1, .5], [1318, .12, .1, .5], [1568, .24, .16, .6]] },
  };

  const NAMES = {
    chime: 'Chime', bell: 'Bell', digital: 'Digital', marimba: 'Marimba', pulse: 'Pulse',
    siren: 'Siren', gentle: 'Gentle', arpeggio: 'Arpeggio', tick: 'Tick', drip: 'Drip',
    classic: 'Classic alarm', cosmic: 'Cosmic', zen: 'Zen bowl', urgent: 'Urgent',
  };

  let ctx = null;
  const active = new Map(); // key -> handle, so one alert can be stopped without silencing the rest

  // spaces and '#' are legal in a Windows path and fatal in a bare URL
  const fileUrl = (p) => (/^(file|https?):/i.test(p) ? p : encodeURI('file:///' + String(p).replace(/\\/g, '/')).replace(/#/g, '%23'));

  function audio() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function ring(name, master) {
    const p = P[name] || P.chime;
    const ac = audio();
    const t0 = ac.currentTime + 0.02;
    for (const [f, at, len, g = 1] of p.notes) {
      const osc = ac.createOscillator();
      const env = ac.createGain();
      osc.type = p.wave;
      osc.frequency.setValueAtTime(f, t0 + at);
      env.gain.setValueAtTime(0, t0 + at);
      env.gain.linearRampToValueAtTime(g * 0.25, t0 + at + Math.min(0.03, len / 3));
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      osc.connect(env).connect(master);
      osc.start(t0 + at);
      osc.stop(t0 + at + len + 0.05);
    }
    return p.every;
  }

  function playBuiltin(name, { volume = 1, loop = false, gradual = false } = {}, key) {
    const ac = audio();
    const master = ac.createGain();
    master.connect(ac.destination);
    master.gain.value = gradual ? volume * 0.12 : volume;
    if (gradual) master.gain.linearRampToValueAtTime(volume, ac.currentTime + 18);

    let timer = null;
    const once = () => {
      const every = ring(name, master);
      if (loop) timer = setTimeout(once, every * 1000);
    };
    once();
    const handle = {
      stop() {
        clearTimeout(timer);
        try {
          master.gain.cancelScheduledValues(ac.currentTime);
          master.gain.setValueAtTime(master.gain.value, ac.currentTime);
          master.gain.linearRampToValueAtTime(0, ac.currentTime + 0.12);
          setTimeout(() => master.disconnect(), 200);
        } catch {}
        if (active.get(key) === handle) active.delete(key);
      },
    };
    active.set(key, handle);
    return handle;
  }

  function playFile(file, { volume = 1, loop = false, gradual = false } = {}, key) {
    const el = new Audio(fileUrl(file));
    el.loop = loop;
    el.volume = Math.max(0, Math.min(1, gradual ? volume * 0.15 : volume));
    el.play().catch((e) => console.warn('audio failed', e));
    let ramp = null;
    if (gradual) {
      const step = (volume - el.volume) / 36;
      ramp = setInterval(() => {
        el.volume = Math.min(volume, el.volume + step);
        if (el.volume >= volume) clearInterval(ramp);
      }, 500);
    }
    const handle = {
      stop() { clearInterval(ramp); el.pause(); el.src = ''; if (active.get(key) === handle) active.delete(key); },
    };
    active.set(key, handle);
    return handle;
  }

  let seq = 0;
  window.Sounds = {
    fileUrl,
    list: Object.keys(P).map((k) => ({ id: 'builtin:' + k, name: NAMES[k] })),
    // `key` names this sound so it can be stopped on its own; omit it and you get a
    // handle only the caller holds
    play(spec, key = `s${++seq}`) {
      if (!spec || spec.enabled === false) return { stop() {} };
      const src = spec.source || 'builtin:chime';
      return src.startsWith('builtin:')
        ? playBuiltin(src.slice(8), spec, key)
        : playFile(src, spec, key);
    },
    stop(key) { active.get(key)?.stop(); },
    stopAll() { for (const h of [...active.values()]) h.stop(); },
    speak(tts) {
      if (!tts) return;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(tts.text || '');
        u.rate = tts.rate ?? 1;
        u.pitch = tts.pitch ?? 1;
        u.volume = tts.volume ?? 1;
        const voices = window.speechSynthesis.getVoices();
        if (tts.voice) {
          const v = voices.find((x) => x.name === tts.voice);
          if (v) u.voice = v;
        }
        if (tts.repeat > 1) {
          let n = 0;
          u.onend = () => { if (++n < tts.repeat) window.speechSynthesis.speak(u); };
        }
        window.speechSynthesis.speak(u);
      } catch (e) { console.warn('tts failed', e); }
    },
  };
})();
