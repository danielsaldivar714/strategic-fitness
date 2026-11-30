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
  let recovery = null;

  function fail(message) {
    throw new Error(message);
  }

  function parse(text, limit = maxBytes) {
    if (typeof text !== 'string' || text.length === 0 || text.length > limit) {
      fail('The file is empty or exceeds its size limit.');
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

  function wellnessRow(row, migrating = false) {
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
        // The prototype permitted fractional fatigue and unrestricted weight/nutrition inputs.
        // Preserve those measurements exactly; new entries still follow the current form limits.
        const legacyField = ['fatigue', 'weight', 'protein', 'calories'].includes(field);
        if ((migrating !== true && row.legacyMeasurement !== true) || !legacyField ||
            !Number.isFinite(value) || Math.abs(value) > 1e9 ||
            (field === 'fatigue' && (value < 1 || value > 5))) {
          fail('Invalid wellness value for ' + field + '.');
        }
        result.legacyMeasurement = true;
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
    // Prototype history records omit the prescription snapshot. Account for its expansion
    // incrementally before a compact legacy file can allocate thousands of full schedules.
    const encoder = new TextEncoder();
    let expandedBytes = 0;
    const history = state.history.map(item => {
      const session = root.Training.normalizeSession(item, plans, true);
      if (item.exercises == null) {
        expandedBytes += encoder.encode(JSON.stringify(session)).length;
        if (expandedBytes > maxBytes) fail('Expanded prototype history exceeds the database limit.');
      }
      return session;
    });
    const active = state.active === null ? null : root.Training.normalizeSession(state.active, plans, false);
    const wellness = state.wellness.map(row => wellnessRow(row));
    return { version: 2, days: state.days, plans, history, active, wellness };
  }

  function empty() {
    return { version: 2, days: 3, plans: root.Training.plans, history: [], active: null, wellness: [] };
  }

  function fromLegacy(old) {
    if (!old || old.version !== 1 || !Array.isArray(old.history)) fail('Expected a Strategic Fitness version 1 backup.');
    // v1 wrote history and cleared its draft in two operations; reconcile interrupted finishes.
    const logs = old.wellness ?? [];
    if (!Array.isArray(logs) || logs.length > 20000) fail('Invalid prototype wellness list.');
    return merge(empty(), { ...empty(), history: old.history, active: old.active ?? null,
      plans: old.plans ?? root.Training.plans, wellness: logs.map(row => wellnessRow(row, true)) });
  }

  function readLegacyKeys() {
    const raw = {};
    for (const key of legacyKeys) {
      const text = root.localStorage.getItem(key);
      if (text !== null) raw[key] = text;
    }
    return Object.keys(raw).length ? raw : null;
  }

  function parseLegacyKeys(raw) {
    const legacy = { version: 1, history: [] };
    for (const key of Object.keys(raw)) legacy[key] = parse(raw[key]);
    return legacy;
  }

  function verifiedMigration(state, current) {
    const next = write(state, current);
    const verified = nativeResult(root.NativeStore.read());
    if (verified.revision !== next || verified.state !== encode(state)) {
      fail('Migration could not be verified. The original data is still on this device.');
    }
    for (const key of legacyKeys) root.localStorage.removeItem(key);
    return next;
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
    recovery = null;
    const db = nativeResult(root.NativeStore.read());
    if (!Number.isSafeInteger(db.revision) || db.revision < 0 || (db.revision === 0) !== (db.state === null)) {
      fail('Invalid device storage metadata.');
    }
    let state = db.state === null ? normalize(empty()) : normalize(parse(db.state));
    let current = db.revision;
    const raw = readLegacyKeys();
    if (raw) {
      // A process kill between commit and cleanup retries the same additive migration.
      try {
        const legacy = fromLegacy(parseLegacyKeys(raw));
        state = db.state === null ? legacy : merge(state, legacy);
        encode(state);
      } catch (error) {
        recovery = { raw, db, saved: false };
        throw error;
      }
      current = verifiedMigration(state, current);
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

  async function exportLegacyRecovery() {
    const item = recovery;
    if (!item) fail('No prototype recovery data is available.');
    // Keep the exact source strings even if a damaged value cannot be parsed as JSON.
    const text = JSON.stringify({ format: 'strategic-fitness-legacy-recovery', version: 1, entries: item.raw });
    await transfer('recovery', text);
    item.saved = true;
  }

  // Called only after the lossless original has been written and read back. Recover
  // distinct compatible entries even when another record, or a different key, is damaged.
  function salvageLegacy(base, raw) {
    const state = { ...base, history: base.history.slice(), wellness: base.wellness.slice() };
    const starts = new Set(state.history.map(item => item.start));
    const dates = new Set(state.wellness.map(item => item.date));
    const encoder = new TextEncoder();
    let available = maxBytes - encoder.encode(encode(base)).length;
    function fits(item) {
      const cost = encoder.encode(JSON.stringify(item)).length + 1;
      if (cost > available) return false;
      available -= cost;
      return true;
    }
    function values(key) {
      if (!raw[key]) return [];
      try {
        const list = parse(raw[key]);
        return Array.isArray(list) ? list : [];
      } catch { return []; }
    }
    for (const item of values('history')) {
      if (available < 100 || state.history.length >= 20000) break;
      try {
        const session = root.Training.normalizeSession(item, root.Training.plans, true);
        if (!starts.has(session.start) && state.active?.start !== session.start && fits(session)) {
          state.history.push(session);
          starts.add(session.start);
        }
      } catch { /* Retained in the recovery file. */ }
    }
    for (const item of values('wellness')) {
      if (available < 15 || state.wellness.length >= 20000) break;
      try {
        const row = wellnessRow(item, true);
        if (!dates.has(row.date) && fits(row)) {
          state.wellness.push(row);
          dates.add(row.date);
        }
      } catch { /* Retained in the recovery file. */ }
    }
    if (!state.active && raw.active) {
      try {
        const draft = root.Training.normalizeSession(parse(raw.active), root.Training.plans, false);
        if (!starts.has(draft.start) && fits(draft)) state.active = draft;
      } catch { /* Retained in the recovery file. */ }
    }
    return state;
  }

  async function readLegacy() {
    const doc = parse(await transfer('legacy'), 32 * 1024 * 1024);
    if (doc?.format === 'strategic-fitness-legacy-recovery') {
      if (doc.version !== 1 || !doc.entries || typeof doc.entries !== 'object' ||
          !Object.keys(doc.entries).every(key => legacyKeys.includes(key))) fail('Invalid prototype recovery file.');
      return fromLegacy(parseLegacyKeys(doc.entries));
    }
    return fromLegacy(doc);
  }

  function continueAfterLegacyRecovery() {
    const item = recovery;
    if (!item || !item.saved) fail('Save the original recovery file first.');
    if (JSON.stringify(readLegacyKeys()) !== JSON.stringify(item.raw)) fail('Prototype data changed. Reopen the app and save another recovery file.');
    const state = item.db.state === null ? normalize(empty()) : normalize(parse(item.db.state));
    revision = verifiedMigration(salvageLegacy(state, item.raw), item.db.revision);
    recovery = null;
  }

  root.FitnessStore = Object.freeze({
    load, save, merge, backup, readBackup, documentResult,
    hasLegacyRecovery: () => recovery !== null, exportLegacyRecovery, continueAfterLegacyRecovery,
    exportHistory: text => transfer('history', text),
    readPlan: () => transfer('plan'),
    readLegacy
  });
})();
