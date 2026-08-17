/* Sample state used by the smoke test and the screenshot tool. */
const base = {
  enabled: true, category: 'health', preAlerts: [10],
  snooze: { enabled: true, minutes: 5, max: 3 },
  challenge: { type: 'math', difficulty: 'easy' },
};

module.exports = function fixture() {
  return {
    reminders: [
      { ...base, id: 'r1', title: 'Take pills', time: '08:30', repeat: { type: 'daily' }, nextFire: Date.now() + 3600000,
        alert: { kind: 'card', template: 'meds', title: 'Take pills', message: 'Two of the blue ones' } },
      { ...base, id: 'r2', title: 'Stand up and stretch', time: '14:00', category: 'fitness',
        repeat: { type: 'weekly', days: [1, 3, 5] }, nextFire: Date.now() + 7200000,
        alert: { kind: 'banner', template: 'toast' }, challenge: { type: 'none' } },
      { ...base, id: 'r3', title: 'Stand-up meeting', time: '09:15', category: 'work', preAlerts: [5],
        repeat: { type: 'weekdays' }, nextFire: Date.now() + 20 * 3600000,
        alert: { kind: 'notification', template: 'toast' }, challenge: { type: 'none' } },
      { ...base, id: 'r4', title: 'Pay the rent', time: '10:00', category: 'money', enabled: false,
        repeat: { type: 'monthly', day: 1 }, nextFire: null,
        alert: { kind: 'takeover', template: 'redalert' }, challenge: { type: 'type', difficulty: 'hard' } },
    ],
    timers: [{ id: 't1', label: 'Pasta', total: 600, endsAt: Date.now() + 312000, running: true }],
    history: [
      { at: Date.now() - 60000, id: 'r1', title: 'Take pills', action: 'dismissed' },
      { at: Date.now() - 900000, id: 'r2', title: 'Stand up and stretch', action: 'snoozed', minutes: 5 },
      { at: Date.now() - 3600000, id: 'r3', title: 'Stand-up meeting', action: 'fired', kind: 'notification' },
      { at: Date.now() - 7200000, id: 'r1', title: 'Take pills', action: 'missed', note: 'alerts paused' },
    ],
    stats: { [new Date().toISOString().slice(0, 10)]: { fired: 6, dismissed: 4, snoozed: 2, missed: 1 } },
    settings: {
      startOnStartup: true, startMinimised: false, closeToTray: true, minimiseToTray: true,
      theme: 'dark', accent: '#3e91f0', clock24h: false, defaultSnooze: 5, maxSnooze: 3,
      masterVolume: 0.8, gradualVolume: true, alertDisplay: 'primary', bannerCorner: 'top-right',
      catchupMinutes: 60, dnd: { enabled: false, from: '23:00', to: '07:00', mode: 'silent' },
      hotkeys: { quickAdd: 'Control+Alt+R', snoozeAll: 'Control+Alt+S', dismissAll: 'Control+Alt+D' },
      confirmDelete: true, keepHistoryDays: 30, animations: true,
    },
    pausedUntil: 0, version: '1.0.0', dataPath: 'C:\\Users\\you\\AppData\\Roaming\\glorious-reminder\\data.json',
  };
};
