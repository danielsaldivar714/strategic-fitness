/* Encrypted persistence is owned by the phone. DOM storage is read only for v1 migration. */
(() => {
  'use strict';

  const root = globalThis;
  const maxBytes = 8 * 1024 * 1024;
  const legacyKeys = ['history', 'wellness', 'active'];
  const metrics = {
    sleep: [0, 24], fatigue: [1, 5], weight: [0, 1500], bodyFat: [0, 100],
    protein: [0, 1000], calories: [0, 30000], restingBpm: [20, 250]
  };
  const wholeNumbers = new Set(['fatigue', 'restingBpm']);
  let revision = null;
  let pending = null;
  let nextRequest = 0;

  function fail(message) {
    throw new Error(message);
  }

  function parse(text) {
    if (typeof text !== 'string' || text.length === 0 || text.length > maxBytes) {
      fail('The file is empty or exceeds the 8 MiB limit.');
    }
    try {
      return JSON.parse(text);
    } catch {
      fail('The file does not contain valid JSON.');
    }
  }

  function nativeResult(response) {
    const data = JSON.parse(response);
    if (data.ok !== true) fail(data.error || 'Device storage is unavailable.');
    return data;
  }

  function wellnessRow(row) {
    if (!row || typeof row !== 'object' || typeof row.date !== 'string') fail('Invalid wellness log.');
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/.exec(row.date);
    if (!match || !Number.isFinite(Date.parse(row.date))) fail('Invalid wellness date.');
    const check = new Date(match[1] + '-' + match[2] + '-' + match[3] + 'T00:00:00Z');
    if (check.toISOString().slice(0, 10) !== row.date.slice(0, 10)) fail('Invalid calendar day.');
    const result = { date: row.date };
    for (const [field, [min, max]] of Object.entries(metrics)) {
      const value = row[field];
      if (value == null) continue;
      if (!Number.isFinite(value) || value < min || value > max || (wholeNumbers.has(field) && !Number.isInteger(value))) {
        fail('Invalid wellness value for ' + field + '.');
      }
      result[field] = value;
    }
    if (Object.keys(result).length === 1) fail('A wellness log must contain a measurement.');
    return result;
  }

  function normalize(state) {
    if (!state || state.version !== 2) fail('Unsupported data version. Update the app before opening this file.');
    if ((state.days !== 2 && state.days !== 3) || !Array.isArray(state.wellness) || !Array.isArray(state.history) ||
        state.wellness.length > 20000 || state.history.length > 20000 || !Object.prototype.hasOwnProperty.call(state, 'active')) {
      fail('Invalid workout database.');
    }
    const plans = root.Training.validatePlans(state.plans);
    const history = state.history.map(item => root.Training.normalizeSession(item, plans, true));
    const active = state.active === null ? null : root.Training.normalizeSession(state.active, plans, false);
    const wellness = state.wellness.map(wellnessRow);
    return { version: 2, days: state.days, plans, history, active, wellness };
  }

  function empty() {
    return { version: 2, days: 3, plans: root.Training.plans, history: [], active: null, wellness: [] };
  }

  function fromLegacy(old) {
    if (!old || old.version !== 1 || !Array.isArray(old.history)) fail('Expected a Strategic Fitness version 1 backup.');
    // v1 wrote history and cleared its draft in two operations; reconcile interrupted finishes.
    return merge(empty(), { ...empty(), history: old.history, active: old.active ?? null,
      plans: old.plans ?? root.Training.plans, wellness: old.wellness ?? [] });
  }

  function readLegacyKeys() {
    const legacy = { version: 1, history: [] };
    let found = false;
    for (const key of legacyKeys) {
      const raw = root.localStorage.getItem(key);
      if (raw !== null) {
        legacy[key] = parse(raw);
        found = true;
      }
    }
    return found ? fromLegacy(legacy) : null;
  }

  function encode(state) {
    const text = JSON.stringify(state);
    if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes) {
      fail('Workout database exceeds the 8 MiB storage limit.');
    }
    return text;
  }

  function write(state, expected) {
    const result = nativeResult(root.NativeStore.save(encode(state), expected));
    if (!Number.isSafeInteger(result.revision) || result.revision !== expected + 1) fail('Invalid storage revision.');
    return result.revision;
  }

  function load() {
    revision = null;
    const db = nativeResult(root.NativeStore.read());
    if (!Number.isSafeInteger(db.revision) || db.revision < 0 || (db.revision === 0) !== (db.state === null)) {
      fail('Invalid device storage metadata.');
    }
    let state = db.state === null ? normalize(empty()) : normalize(parse(db.state));
    let current = db.revision;
    const legacy = readLegacyKeys();
    if (legacy) {
      // A process kill between commit and cleanup retries the same additive migration.
      state = db.state === null ? legacy : merge(state, legacy);
      current = write(state, current);
      const verified = nativeResult(root.NativeStore.read());
      if (verified.revision !== current || verified.state !== encode(state)) {
        fail('Migration could not be verified. The original data is still on this device.');
      }
      for (const key of legacyKeys) root.localStorage.removeItem(key);
    }
    revision = current;
    return state;
  }

  function save(state) {
    if (revision === null) fail('Open the workout database before making changes.');
    revision = write(normalize(state), revision);
  }

  function combineSession(primary, secondary) {
    if (primary.start !== secondary.start || primary.plan !== secondary.plan ||
        (primary.id && secondary.id && primary.id !== secondary.id) ||
        primary.exercises.length !== secondary.exercises.length ||
        !primary.exercises.every((item, i) => item.name === secondary.exercises[i].name &&
          item.sets === secondary.exercises[i].sets)) {
      fail('These workouts have conflicting exercise lists. Keep both backup files.');
    }
    const merged = { ...primary, sets: { ...secondary.sets, ...primary.sets } };
    if (!merged.id && secondary.id) merged.id = secondary.id;
    return root.Training.normalizeSession(merged, root.Training.plans, merged.end !== undefined);
  }

  function merge(local, incoming) {
    const a = normalize(local);
    const b = normalize(incoming);
    const firstUse = !a.history.length && !a.active && !a.wellness.length && a.days === 3 &&
      JSON.stringify(a.plans) === JSON.stringify(root.Training.validatePlans(root.Training.plans));
    const history = a.history.slice();
    const byStart = new Map();
    const byId = new Map();
    function indexWorkout(item, index) {
      byStart.set(item.start, index);
      if (item.id) byId.set(item.id, index);
    }
    function position(item) {
      return byStart.get(item.start) ?? byId.get(item.id);
    }
    history.forEach(indexWorkout);
    for (const item of b.history) {
      const index = position(item);
      if (index === undefined) {
        indexWorkout(item, history.length);
        history.push(item);
      } else {
        history[index] = combineSession(history[index], item);
        indexWorkout(history[index], index);
      }
    }
    let active = null;
    for (const draft of [a.active, b.active].filter(Boolean)) {
      const index = position(draft);
      if (index !== undefined) {
        history[index] = combineSession(history[index], draft);
      } else if (!active) {
        active = draft;
      } else if (active.start === draft.start) {
        active = combineSession(active, draft);
      } else {
        fail('Both devices have a different unfinished workout. Finish one workout and make a new backup before merging.');
      }
    }
    history.sort((x, y) => x.start - y.start);
    const wellness = new Map(b.wellness.map(row => [row.date, row]));
    for (const row of a.wellness) wellness.set(row.date, { ...wellness.get(row.date), ...row });
    return { version: 2, days: firstUse ? b.days : a.days, plans: firstUse ? b.plans : a.plans,
      history, active, wellness: [...wellness.values()].sort((x, y) => x.date.localeCompare(y.date)) };
  }

  function transfer(operation, payload = '', password = '') {
    if (pending) return Promise.reject(new Error('Finish the current file selection first.'));
    if (operation === 'restore' || operation === 'backup') {
      if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
        return Promise.reject(new Error('Use a backup passphrase of 12 to 256 characters.'));
      }
    }
    return new Promise((resolve, reject) => {
      const id = ++nextRequest;
      pending = { id, resolve, reject };
      try {
        nativeResult(root.NativeStore.pick(operation, payload, password, id));
      } catch (error) {
        pending = null;
        reject(error);
      }
    });
  }

  function documentResult(id) {
    if (!pending || pending.id !== id) return;
    const { resolve, reject } = pending;
    pending = null;
    try {
      resolve(nativeResult(root.NativeStore.takeResult(id)).value);
    } catch (error) {
      reject(error);
    }
  }

  async function readBackup(password) {
    const state = normalize(parse(await transfer('restore', '', password)));
    // Elapsed-realtime and boot counters belong only to the source device.
    if (state.active) {
      delete state.active.startElapsedMs;
      delete state.active.bootId;
    }
    return state;
  }

  function backup(password) {
    const db = nativeResult(root.NativeStore.read());
    const snapshot = db.state === null ? normalize(empty()) : normalize(parse(db.state));
    return transfer('backup', encode(snapshot), password);
  }

  root.FitnessStore = Object.freeze({
    load, save, merge, backup, readBackup, documentResult,
    exportHistory: text => transfer('history', text),
    readPlan: () => transfer('plan'),
    readLegacy: async () => fromLegacy(parse(await transfer('legacy')))
  });
})();
