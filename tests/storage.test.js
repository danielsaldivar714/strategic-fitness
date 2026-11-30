'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const assets = path.join(__dirname, '../app/src/main/assets');
const scripts = ['training.js', 'storage.js'].map(name => fs.readFileSync(path.join(assets, name), 'utf8'));
const sample = { plan: 'A', start: 10000, sets: { '0-0': { exercise: 'Single-leg leg press', w: 40, r: 7 } } };

function fixture(legacy = {}) {
  const db = { revision: 0, state: null };
  const disk = new Map(Object.entries(legacy));
  const result = { ok: true, value: '' };
  const env = vm.createContext({ TextEncoder, localStorage: {
    getItem: key => disk.get(key) ?? null,
    removeItem: key => disk.delete(key)
  }, NativeStore: {
    read: () => JSON.stringify({ ok: true, ...db }),
    save: (json, expected) => {
      if (expected !== db.revision) return JSON.stringify({ ok: false, error: 'Stale revision' });
      db.state = json;
      return JSON.stringify({ ok: true, revision: ++db.revision });
    },
    pick: (op, payload, password, id) => {
      queueMicrotask(() => env.FitnessStore.documentResult(id));
      return JSON.stringify({ ok: true });
    },
    takeResult: () => JSON.stringify(result)
  } });
  scripts.forEach(source => vm.runInContext(source, env));
  return { store: env.FitnessStore, db, disk, result, native: env.NativeStore };
}

test('migrates v1 active, history and wellness once, preserving unrelated DOM storage', () => {
  const f = fixture({ active: JSON.stringify(sample),
    history: JSON.stringify([{ ...sample, start: 1, end: 4_000_000 }]),
    wellness: JSON.stringify([{ date: '2024-02-29T12:00:00.000Z', weight: 0, fatigue: 1 }]), unrelated: 'keep' });
  const state = f.store.load();
  assert.equal(state.active.sets['0-0'].w, 40);
  assert.equal(state.history[0].end, 3_600_001);
  assert.equal(state.wellness[0].weight, 0);
  assert.deepEqual([...f.disk.keys()], ['unrelated']);
  assert.equal(f.store.load().history.length, 1);
  assert.equal(f.db.revision, 1);
});

test('a v1 interruption after finishing a session does not resurrect its draft', () => {
  const f = fixture({ active: JSON.stringify(sample), history: JSON.stringify([{ ...sample, end: 12000 }]) });
  const state = f.store.load();
  assert.equal(state.active, null);
  assert.equal(state.history.length, 1);
  assert.equal(state.history[0].sets['0-0'].r, 7);
});

test('migration keeps original data on bad input, failed write or failed verification', () => {
  for (const cause of ['input', 'write', 'verification']) {
    const f = fixture({ active: cause === 'input' ? '{' : JSON.stringify(sample) });
    if (cause === 'write') f.native.save = () => '{"ok":false,"error":"full"}';
    if (cause === 'verification') {
      let readCount = 0;
      f.native.read = () => JSON.stringify({ ok: true, revision: readCount++, state: null });
    }
    assert.throws(() => f.store.load());
    assert.ok(f.disk.has('active'));
    assert.throws(() => f.store.save({}), /Open the workout database/);
  }
});

test('invalid metric, impossible date, future schema or stale writer cannot overwrite stored data', () => {
  const f = fixture();
  const state = f.store.load();
  f.store.save(state);
  const initial = f.db.state;
  for (const row of [{ date: '2025-02-29', sleep: 8 }, { date: '2025-02-28', restingBpm: -1 },
    { date: 'bad', protein: 9 }, { date: '2025-02-28', calories: Infinity }]) {
    assert.throws(() => f.store.save({ ...state, wellness: [row] }));
  }
  f.db.revision++;
  assert.throws(() => f.store.save({ ...state, days: 2 }), /Stale revision/);
  assert.equal(f.db.state, initial);
  f.db.state = '{"version":99}';
  assert.throws(() => f.store.load(), /Unsupported data version/);
  assert.throws(() => f.store.save(state), /Open the workout database/);
});

test('merge deduplicates snapshots, combines sets and daily values, and closes completed drafts', () => {
  const f = fixture();
  const base = f.store.load();
  const a = { ...base, active: sample, days: 2, wellness: [{ date: '2024-02-29', sleep: 7 }] };
  const b = { ...base, history: [{ ...sample, end: 11000,
    sets: { '0-1': { exercise: 'Single-leg leg press', w: 45, r: 6 } } }],
    wellness: [{ date: '2024-02-29', sleep: 5, protein: 30 }] };
  const merged = f.store.merge(a, b);
  assert.equal(merged.days, 2);
  assert.equal(merged.active, null);
  assert.equal(merged.history.length, 1);
  assert.equal(Object.keys(merged.history[0].sets).length, 2);
  assert.equal(merged.wellness[0].protein, 30);
  assert.equal(merged.wellness[0].sleep, 7);
  const again = f.store.merge(merged, b);
  assert.equal(again.history.length, 1);
  assert.equal(again.wellness.length, 1);
  assert.equal(f.store.merge(base, a).days, 2);
  assert.throws(() => f.store.merge(a, { ...base, active: { ...sample, start: 5000 } }), /unfinished workout/);
});

test('file bridge isolates device timers and rejects malformed or cancelled imports', async () => {
  const f = fixture();
  const state = f.store.load();
  f.result.value = JSON.stringify({ ...state, active: { ...sample, startElapsedMs: 42, bootId: 8 } });
  const pending = f.store.readBackup('test backup secret');
  await assert.rejects(f.store.readPlan(), /current file selection/);
  const restored = await pending;
  assert.equal(restored.active.bootId, undefined);
  assert.equal(restored.active.startElapsedMs, undefined);
  f.result.value = '{"version":7}';
  await assert.rejects(f.store.readBackup('test backup secret'), /Unsupported data version/);
  f.result.value = JSON.stringify({ version: 1, history: [{ ...sample, end: 12000 }] });
  assert.equal((await f.store.readLegacy()).history.length, 1);
  f.result.ok = false;
  f.result.error = 'File selection cancelled.';
  await assert.rejects(f.store.readPlan(), /cancelled/);
  await assert.rejects(f.store.backup('x'), /12 to 256/);
  assert.equal(f.db.state, null);
});

test('older history-only backups and prototype numbers survive conversion and subsequent saves', async () => {
  const outlier = { ...sample, end: 14000, sets: { '0-0': { exercise: 'Single-leg leg press', w: 6000, r: 2.5 } } };
  const f = fixture({ history: JSON.stringify([outlier]),
    wellness: JSON.stringify([{ date: '2024-03-01', fatigue: 2.5, protein: 1010 }]) });
  const state = f.store.load();
  assert.equal(state.wellness[0].fatigue, 2.5);
  assert.equal(state.history[0].sets['0-0'].w, 6000);
  f.store.save(state);
  assert.equal(f.store.load().history[0].sets['0-0'].r, 2.5);
  f.result.value = JSON.stringify({ version: 1, history: [outlier] });
  assert.equal((await f.store.readLegacy()).history[0].sets['0-0'].legacyMeasurement, true);
});

test('an unreadable prototype key can be recovered byte-for-byte before other records migrate', async () => {
  const f = fixture({ active: '{damaged', history: JSON.stringify([{ ...sample, end: 12000 }]),
    wellness: JSON.stringify([{ date: '2024-02-29', sleep: 7 }]) });
  assert.throws(() => f.store.load());
  assert.equal(f.store.hasLegacyRecovery(), true);
  assert.throws(() => f.store.continueAfterLegacyRecovery(), /Save the original/);
  const picker = f.native.pick;
  let exported;
  f.native.pick = (...args) => {
    assert.equal(args[0], 'recovery');
    exported = JSON.parse(args[1]);
    return picker(...args);
  };
  f.result.ok = false;
  await assert.rejects(f.store.exportLegacyRecovery());
  assert.throws(() => f.store.continueAfterLegacyRecovery(), /Save the original/);
  f.result.ok = true;
  await f.store.exportLegacyRecovery();
  assert.equal(exported.entries.active, '{damaged');
  assert.equal(exported.entries.history, f.disk.get('history'));
  const before = f.disk.get('active');
  f.disk.set('active', 'updated');
  assert.throws(() => f.store.continueAfterLegacyRecovery(), /changed/);
  assert.ok(f.disk.has('active'));
  f.disk.set('active', before);
  f.store.continueAfterLegacyRecovery();
  assert.equal(f.disk.size, 0);
  assert.equal(f.store.hasLegacyRecovery(), false);
  assert.equal(f.store.load().history.length, 1);
  assert.equal(f.store.load().wellness[0].sleep, 7);
  exported.entries.active = 'null'; // A repaired private copy can be imported again.
  f.native.pick = picker;
  f.result.value = JSON.stringify(exported);
  assert.equal((await f.store.readLegacy()).history.length, 1);
});

test('unreadable encrypted data cannot be bypassed through the prototype recovery action', () => {
  const f = fixture({ active: '{damaged' });
  f.native.read = () => '{"ok":false,"error":"Authentication failed"}';
  assert.throws(() => f.store.load(), /Authentication failed/);
  assert.equal(f.store.hasLegacyRecovery(), false);
  assert.throws(() => f.store.continueAfterLegacyRecovery());
  assert.ok(f.disk.has('active'));
});
