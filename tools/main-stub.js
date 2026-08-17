/* Loads src/main.js with a stand-in for `electron`, so the scheduler, the dispatcher
   and the store can be tested without starting the app. Everything under test is the
   real code — only the Electron surface is fake.

   Returns the module plus `log`, a record of everything main.js asked Electron to do. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const SRC = path.join(__dirname, '..', 'src', 'main.js');
let nth = 0;

module.exports = function loadMain(userData) {
  const log = [];
  const handlers = new Map();
  const listeners = new Map();
  const display = { workArea: { x: 0, y: 0, width: 1920, height: 1040 }, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };

  class Win {
    constructor(opts) {
      this.opts = opts;
      this.webContents = { id: log.length + 1, send: (channel, msg) => log.push({ channel, msg }), isLoading: () => false, once() {} };
      log.push({ window: opts.width + 'x' + opts.height });
    }
    setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} setIgnoreMouseEvents() {} removeMenu() {}
    loadFile() {} once() {} on() {} show() {} focus() {} hide() {} minimize() {}
    isDestroyed() { return false; } isMinimized() { return false; } isVisible() { return false; }
    close() { log.push({ closed: true }); }
  }
  Win.getAllWindows = () => [];
  Win.fromWebContents = () => null;

  const electron = {
    app: {
      getPath: () => userData, getVersion: () => '0.0.0', isPackaged: false, isQuitting: false,
      setLoginItemSettings() {}, getLoginItemSettings: () => ({ wasOpenedAsHidden: false }),
      setAppUserModelId() {}, quit() {}, on() {}, whenReady: () => new Promise(() => {}),
      requestSingleInstanceLock: () => false, // leaves main.js's boot block alone
    },
    BrowserWindow: Win,
    Tray: class { setToolTip(t) { log.push({ tooltip: t }); } on() {} setContextMenu() {} popUpContextMenu() {} displayBalloon(o) { log.push({ balloon: o }); } },
    Menu: { buildFromTemplate: () => ({}) },
    ipcMain: { handle: (c, fn) => handlers.set(c, fn), on: (c, fn) => listeners.set(c, fn), emit: (c, ...a) => listeners.get(c) && listeners.get(c)(...a) },
    Notification: class { constructor(o) { log.push({ toast: o.title }); } on() {} show() {} },
    screen: {
      getAllDisplays: () => [display], getPrimaryDisplay: () => display,
      getDisplayNearestPoint: () => display, getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    },
    dialog: { showOpenDialog: async () => ({ canceled: true }), showSaveDialog: async () => ({ canceled: true }) },
    globalShortcut: { unregisterAll() {}, register: () => true },
    shell: { showItemInFolder() {} },
    nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
    powerMonitor: { on() {} },
  };

  // main.js keeps its state module-scoped; re-export what the tests need to reach
  const schedule = JSON.stringify(path.join(__dirname, '..', 'src', 'shared', 'schedule'));
  const patched = fs.readFileSync(SRC, 'utf8')
    .replace("require('./shared/schedule')", `require(${schedule})`)
    + '\nmodule.exports = { get db() { return db }, set db(v) { db = v }, get ioError() { return ioError },'
    + ' load, save, tick, dispatch, buildPayload, fireReminder, closeAlert, dismissAllOpen, snoozeAllOpen,'
    + ' openAlerts, reschedule, DEFAULT_SETTINGS };\n';

  const file = path.join(os.tmpdir(), `main-under-test-${process.pid}-${++nth}.js`);
  fs.writeFileSync(file, patched);

  const realLoad = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return electron;
    return realLoad.call(this, request, ...rest);
  };
  let M;
  try { M = require(file); } finally { Module._load = realLoad; fs.rmSync(file, { force: true }); }

  M.log = log;
  M.handlers = handlers;
  M.reset = () => { log.length = 0; M.openAlerts.clear(); };
  return M;
};
