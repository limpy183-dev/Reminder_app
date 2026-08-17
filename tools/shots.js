/* Renders each screen and alert type to shots/*.png without touching your real data.
   Run: npm run shots */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const fixture = require('./fixture');

app.setPath('userData', path.join(app.getPath('temp'), 'glorious-reminder-shots'));
const OUT = path.join(__dirname, '..', 'shots');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// windows are created and destroyed one at a time — don't let Electron quit at zero
app.on('window-all-closed', () => {});

const PAYLOAD = {
  alertId: 'shot', reminderId: 'r1',
  title: 'Take your medication', message: 'Two blue ones, with a full glass of water.',
  accent: '#3e91f0', textColor: '#fff', fontSize: 1, dim: 0.55, blur: true, duration: 0,
  sound: { enabled: false }, snooze: { enabled: true, minutes: 5, left: 3 }, challenge: null,
};

const SHOTS = [
  { name: 'alert-alarmclock', kind: 'alarmclock', template: 'sunrise', animation: 'fade', effect: 'none' },
  { name: 'alert-alarmclock-midnight', kind: 'alarmclock', template: 'midnight', effect: 'stars' },
  { name: 'alert-card-aurora', kind: 'card', template: 'aurora', effect: 'bokeh', icon: '💊',
    checklist: ['Blue tablet', 'Glass of water', 'Tick it off'] },
  { name: 'alert-card-celebrate', kind: 'card', template: 'confetti', effect: 'confetti', icon: '🎉',
    title: 'Two weeks running', message: 'You have not missed this one once.' },
  { name: 'alert-takeover', kind: 'takeover', template: 'redalert', effect: 'pulse', icon: '🛑',
    title: 'GET UP', message: 'You set this yesterday and you meant it.' },
  { name: 'alert-fullscreen', kind: 'fullscreen', template: 'billboard', title: 'LEAVE NOW',
    message: 'Train at 18:42. It is a 12 minute walk.' },
  { name: 'alert-countdown', kind: 'countdown', template: 'pomodoro', duration: 1500,
    title: 'Focus block', message: 'Phone face down.' },
  { name: 'alert-matrix', kind: 'matrix', template: 'terminal' },
  { name: 'alert-sticky', kind: 'sticky', template: 'paper', w: 360, h: 320,
    title: 'Call the dentist', message: 'Before 5pm, they close early on Fridays.' },
  { name: 'alert-banner', kind: 'banner', template: 'toast', w: 440, h: 168, duration: 10 },
  { name: 'alert-ticker', kind: 'ticker', template: 'newsflash', w: 1280, h: 72 },
  { name: 'challenge-math', kind: 'card', template: 'glass',
    challenge: { type: 'math', difficulty: 'medium' }, openChallenge: true },
  { name: 'challenge-memory', kind: 'card', template: 'neon', effect: 'scan',
    challenge: { type: 'memory', difficulty: 'medium' }, openChallenge: true },
  { name: 'challenge-hold', kind: 'takeover', template: 'blackout',
    challenge: { type: 'hold', difficulty: 'medium' }, openChallenge: true },
];

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const payloads = new Map();
  ipcMain.handle('state:get', () => fixture());
  ipcMain.handle('alert:payload', (e) => payloads.get(e.sender.id) || null);
  for (const ch of ['reminder:save', 'reminder:delete', 'reminder:toggle', 'reminder:test', 'settings:set',
    'timer:set', 'app:pause', 'app:snoozeAll', 'app:dismissAll', 'dialog:pickFile', 'data:export',
    'data:import', 'data:folder', 'win:action', 'preview:sound', 'preview:tts', 'worker:stop', 'alert:action']) {
    ipcMain.handle(ch, () => null);
  }

  const base = {
    show: false, backgroundColor: '#000000',
    webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'), contextIsolation: true },
  };
  const grab = async (win, name) => {
    // hidden windows throttle CSS animations, so entrance animations would be
    // caught mid-fade — settle them before capturing
    await win.webContents.executeJavaScript(`
      document.body.classList.remove('boot');
      // drop the animation classes outright — a running animation outranks inline
      // styles. classList, not a regex: \\b in a template literal is a backspace.
      document.querySelectorAll('.anim').forEach((n) => {
        n.classList.remove('anim');
        [...n.classList].filter((c) => c.startsWith('a-')).forEach((c) => n.classList.remove(c));
      });
    `).catch(() => {});
    await wait(250); // hidden windows have no vsync — let the repaint land before capturing
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG());
    console.log('  ' + name + '.png');
  };

  console.log('app screens');
  const win = new BrowserWindow({ ...base, width: 460, height: 900 });
  await win.loadFile(path.join(__dirname, '..', 'src', 'ui', 'index.html'));
  await wait(900);
  await grab(win, 'app-reminders');

  for (const v of ['timer', 'history', 'settings']) {
    await win.webContents.executeJavaScript(`go(${JSON.stringify(v)})`);
    await wait(400);
    await grab(win, 'app-' + v);
  }

  await win.webContents.executeJavaScript('go("reminders"); openEditor(S.reminders[0])');
  await wait(500);
  await grab(win, 'app-editor');
  await win.webContents.executeJavaScript(
    'document.querySelector(".sheet .body").scrollTop = document.querySelector(".sheet .body").scrollHeight * 0.42');
  await wait(300);
  await grab(win, 'app-editor-alerttypes');
  win.destroy();

  console.log('alerts');
  for (const s of SHOTS) {
    const w = new BrowserWindow({ ...base, width: s.w || 1280, height: s.h || 800 });
    payloads.set(w.webContents.id, { ...PAYLOAD, ...s });
    try {
      await w.loadFile(path.join(__dirname, '..', 'src', 'alert', 'alert.html'));
      await wait(s.kind === 'matrix' ? 2200 : 900);
      if (s.openChallenge) {
        await w.webContents.executeJavaScript('showChallenge(() => {})').catch(() => {});
        await wait(s.challenge.type === 'memory' ? 2000 : 1400);
      }
      await grab(w, s.name);
    } catch (e) {
      console.log('  SKIP ' + s.name + ' — ' + e.message);
    }
    w.destroy();
    await wait(120);
  }

  console.log('\nwritten to shots/');
  app.exit(0);
});
