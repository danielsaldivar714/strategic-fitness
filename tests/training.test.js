'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Training = require('../app/src/main/assets/training.js');

const hour = 3600000;
const local = (date, time = '12:00') => new Date(date + 'T' + time + ':00').getTime();
const clone = value => JSON.parse(JSON.stringify(value));

function workout(date, plan = 'A', weight = 100, reps = 5, time = '12:00') {
  const t = local(date, time);
  const active = Training.start(plan, Training.plans, t);
  return Training.finish(Training.saveSet(active, 0, 0, weight, reps, t), t + 20 * 60000);
}

test('original four prescriptions retain leg, upper body and specialization targets', () => {
  const upper = {
    A: [['Chest press', 3], ['Shoulder press', 2], ['Triceps pushdown', 2], ['Cable shrug', 2]],
    B: [['Lat pulldown', 3], ['Seated row', 3], ['Cable curl', 2], ['Face pull', 2]],
    C: [['Chest press', 3], ['Lat pulldown', 2], ['Seated row', 2], ['Cable shrug', 2]],
    B2: [['Chest press', 2], ['Lat pulldown', 3], ['Seated row', 3], ['Cable shrug', 2]]
  };
  for (const [name, list] of Object.entries(Training.plans)) {
    assert.deepEqual(list.slice(0, 4).map(ex => [ex.name, ex.sets, ex.minReps, ex.maxReps]), [
      ['Single-leg leg press', 3, 6, 8], ['Leg extension', 2, 8, 10],
      ['Leg curl', 2, 8, 12], ['Calf raise', 2, 10, 15]
    ]);
    assert.deepEqual(list.slice(4).map(ex => [ex.name, ex.sets]), upper[name]);
    assert.ok(Training.estimateMinutes(list) <= 60);
    assert.ok(list.every(ex => ex.instructions.length && ex.alternatives.length));
  }
});

test('plan validation supports v1 tuples and validates the whole imported prescription', () => {
  const tuples = {};
  for (const [name, block] of Object.entries(Training.plans)) {
    tuples[name] = block.map(e => [e.name, e.sets, e.minReps + '–' + e.maxReps, e.instructions,
      e.alternatives.join('; ')]);
  }
  assert.deepEqual(Training.validatePlans(tuples), Training.plans);
  const changed = clone(Training.plans);
  changed.A[0].sets = 12;
  assert.throws(() => Training.validatePlans(changed), /60-minute/);
  changed.A[0].sets = 1;
  changed.C[0].maxReps = 0;
  assert.throws(() => Training.validatePlans(changed));
  assert.throws(() => Training.validatePlans({ A: [], B: [], C: [] }));
  assert.throws(() => Training.start('toString'));
});

test('sessions snapshot imported instructions, record alternatives and overwrite exactly one set', () => {
  const source = clone(Training.plans);
  const active = Training.start('A', source, 100);
  source.A[0].name = 'Changed after start';
  assert.equal(active.exercises[0].name, 'Single-leg leg press');
  const saved = Training.saveSet(active, 0, 0, 60.5, 8, 101, 'Hack squat');
  const edited = Training.saveSet(saved, 0, 0, 0, 12, 102, 'Bilateral leg press');
  assert.deepEqual(active.sets, {});
  assert.equal(saved.sets['0-0'].exercise, 'Hack squat');
  assert.deepEqual(edited.sets, { '0-0': { exercise: 'Bilateral leg press', w: 0, r: 12, group: 'Quadriceps' } });
  assert.throws(() => Training.saveSet(active, 0, 0, -1, 10, 100));
  assert.throws(() => Training.saveSet(active, 0, 0, Infinity, 10, 100));
  assert.throws(() => Training.saveSet(active, 0, 0, 10, 2.5, 100));
  assert.throws(() => Training.saveSet(active, 0, 0, 10, 0, 100));
  assert.throws(() => Training.saveSet(active, 0, 3, 10, 8, 100));
  assert.throws(() => Training.saveSet(active, -1, 0, 10, 8, 100));
  assert.throws(() => Training.saveSet(active, 0, 0, 10, 8, 100, 'Leg curl'));
});

test('hard limit covers saving, rest, resumed timers, and late completion', () => {
  const active = Training.start('B', undefined, 100);
  const deadline = active.start + hour;
  const near = Training.rest(active, 90, deadline - 2000);
  assert.equal(Training.restRemaining(near, deadline - 1000), 1000);
  assert.equal(Training.remaining(near, deadline), 0);
  assert.throws(() => Training.saveSet(near, 0, 0, 1, 1, deadline));
  assert.throws(() => Training.rest(near, 30, deadline));
  assert.deepEqual(Training.finish(near, deadline + hour).end, deadline);
  assert.equal(Training.restRemaining(near, deadline + 1), 0);
  assert.throws(() => Training.saveSet(Training.finish(near, deadline), 0, 0, 1, 1, deadline - 1));
});

test('monotonic clock survives process restarts and same-boot wall clock changes', t => {
  let boot = 7;
  let elapsed = 60000;
  t.after(() => { delete globalThis.NativeClock; });
  globalThis.NativeClock = { elapsedMs: () => elapsed, bootId: () => boot };
  const wall = 2 * hour;
  const active = Training.start('C', Training.plans, wall);
  elapsed += 20 * 60000;
  const recorded = Training.saveSet(active, 0, 0, 90, 8, wall - 5 * 60000);
  const resting = Training.rest(recorded, 90, wall - 5 * 60000);
  const resumed = Training.normalizeSession(clone(resting), Training.plans, false);
  assert.equal(Training.remaining(resumed, wall - hour), 40 * 60000);
  elapsed += 1000;
  assert.equal(Training.restRemaining(resumed, wall + 2 * hour), 89000);
  elapsed += 40 * 60000;
  assert.throws(() => Training.saveSet(resumed, 0, 0, 1, 1, wall - hour));
  assert.equal(Training.finish(resumed, wall - hour).end, wall + hour);
  boot++;
  assert.equal(Training.remaining(resumed, wall + 5 * 60000), 0);
  assert.throws(() => Training.saveSet(resumed, 0, 0, 1, 1, wall + 5 * 60000));
  assert.equal(Training.remaining(resumed, wall - hour), 0);
  assert.equal(Training.remaining(resumed, wall + 2 * hour), 0);
  const recovered = Training.finish(resumed, wall + 5 * 60000);
  assert.deepEqual(recovered.sets, recorded.sets);
  assert.equal(recovered.end - recovered.start, 20 * 60000);
});

test('legacy sessions retain set data and cap runaway timers; bad input fails validation', () => {
  const old = { plan: 'A', start: 0, end: hour * 24, sets: { '0-0': { exercise: 'Single-leg leg press', w: 0, r: 20 } } };
  const upgraded = Training.normalizeSession(old);
  assert.equal(upgraded.end, hour);
  assert.equal(upgraded.sets['0-0'].r, 20);
  assert.equal(upgraded.sets['0-0'].w, 0);
  assert.ok(upgraded.exercises.length);
  assert.deepEqual(Training.normalizeSession(upgraded), upgraded);
  const id = 'C00B6AE1-A52C-4B66-84C5-0784C9696606';
  assert.equal(Training.normalizeSession({ ...old, id }).id, id.toLowerCase());
  assert.throws(() => Training.normalizeSession({ ...old, id: 'test' }));
  assert.throws(() => Training.normalizeSession({ ...old, sets: { '7-5': old.sets['0-0'] } }));
  assert.throws(() => Training.normalizeSession({ ...old, end: null }));
  assert.throws(() => Training.normalizeSession({ ...old, plan: 'constructor' }));
  assert.throws(() => Training.normalizeSession({ ...old, sets: JSON.parse('{"__proto__":{"exercise":"A","w":1,"r":1}}') }));
  assert.throws(() => Training.normalizeSession({ ...old, sets: { '0-0': { exercise: 'Cable shrug', w: 1, r: 1 } } }));
});

test('migration preserves bounded numeric outliers accepted by the prototype across later saves', () => {
  const old = { plan: 'B', start: 100, end: 200, sets: {
    '1-0': { exercise: 'Leg extension', w: 12.5, r: 4.5 },
    '3-0': { exercise: 'Calf raise', w: 10, r: 250 }
  } };
  const upgraded = Training.normalizeSession(old);
  assert.equal(upgraded.sets['1-0'].r, 4.5);
  assert.equal(upgraded.sets['1-0'].legacyMeasurement, true);
  assert.equal(upgraded.sets['3-0'].r, 250);
  assert.deepEqual(Training.normalizeSession(upgraded), upgraded);
  assert.equal(Training.analytics([upgraded], 900).records.find(r => r.name === 'Leg extension').estimatedMax, null);
  old.sets['1-0'].w = 1e9;
  assert.throws(() => Training.normalizeSession(old));
  delete upgraded.sets['1-0'].legacyMeasurement;
  assert.throws(() => Training.normalizeSession(upgraded));
});

test('calendar adapts A/B/C versus A/B2, limited days, skipped sessions, and partial week', () => {
  const mon = local('2026-06-01');
  const fresh = Training.recommend([], 3, [], mon);
  assert.deepEqual(fresh.week.map(s => [s.plan, s.date]), [
    ['A', '2026-06-01'], ['B', '2026-06-03'], ['C', '2026-06-05']
  ]);
  const a = workout('2026-06-01');
  assert.equal(Training.recommend([a], 3, [], local('2026-06-03')).plan, 'B');
  assert.equal(Training.recommend([a], 2, [], local('2026-06-03')).plan, 'B2');
  const late = Training.recommend([a], 3, [], local('2026-06-07'));
  assert.equal(late.plan, 'B2');
  assert.equal(late.date, '2026-06-07');
  const missedMonday = Training.recommend([], 3, [], local('2026-06-04'));
  assert.deepEqual(missedMonday.week.map(s => s.plan), ['A', 'B2']);
  const c = Training.recommend([a, workout('2026-06-03', 'B')], 3, [], local('2026-06-05'));
  assert.equal(c.plan, 'C');
  assert.equal(c.week.filter(s => s.status === 'completed').length, 2);
});

test('two-day recovery spacing remains stable after a logged day, including two sessions on one date', () => {
  const morning = workout('2026-06-01', 'A', 100, 5, '09:00');
  const afternoon = workout('2026-06-01', 'A', 100, 5, '15:00');
  const second = Training.recommend([morning, afternoon], 2, [], local('2026-06-02'));
  assert.equal(second.date, '2026-06-04');
  assert.equal(second.plan, 'B2');
  const shortened = Training.recommend([workout('2026-06-05')], 2, [], local('2026-06-06'));
  assert.equal(shortened.date, '2026-06-07');
});

test('recovery, week rollover, future data and empty timers do not inflate frequency', () => {
  const poorSleep = [{ date: '2026-06-01', sleep: 5 }];
  assert.equal(Training.recommend([], 3, poorSleep, local('2026-06-01')).date, '2026-06-02');
  assert.equal(Training.recommend([], 3, poorSleep, local('2026-06-03')).date, '2026-06-03');
  assert.equal(Training.recommend([workout('2026-06-07')], 2, [], local('2026-06-08')).date, '2026-06-09');
  const history = [workout('2026-06-01'), workout('2026-06-05', 'B2')];
  const rollover = Training.recommend(history, 2, [], local('2026-06-06'));
  assert.equal(rollover.date, '2026-06-08');
  assert.equal(rollover.plan, 'A');
  assert.equal(Training.recommend([workout('2026-06-10'), { ...workout('2026-06-01'), sets: {} }], 3, [],
    local('2026-06-02')).plan, 'A');
});

test('calendar snapshots use local dates across daylight-saving and year boundaries', () => {
  const dates = Training.recommend([], 3, [], local('2026-10-30')).week.map(s => s.date);
  assert.deepEqual(dates, ['2026-10-30', '2026-11-01']);
  const next = Training.recommend([workout('2026-12-28'), workout('2026-12-31', 'B2')], 2, [], local('2027-01-01'));
  assert.equal(next.date, '2027-01-04');
});

test('double progression uses the most recent matching equipment and all target sets', () => {
  const latest = workout('2026-06-03', 'A', 100, 8);
  const older = workout('2026-06-01', 'A', 120, 3);
  const item = Training.plans.A[0];
  assert.match(Training.progression(item, [latest, older]), /Keep the load steady/);
  latest.sets['0-1'] = { ...latest.sets['0-0'] };
  latest.sets['0-2'] = { ...latest.sets['0-0'] };
  assert.match(Training.progression(item, [latest, older]), /smallest available/);
  assert.match(Training.progression(item, [latest, older], 'Hack squat'), /Choose a load/);
  latest.sets['0-2'].r = 5;
  assert.match(Training.progression(item, [latest, older]), /reduce the load/);
});

test('analytics count each saved set once, keep equipment PRs apart and compare calendar weeks', () => {
  const older = workout('2026-05-28', 'A', 100, 6);
  const recent = workout('2026-06-01', 'A', 110, 6);
  recent.sets['0-1'] = { exercise: 'Hack squat', w: 80, r: 15, group: 'Quadriceps' };
  const sameWeight = workout('2026-06-03', 'B', 110, 8);
  const empty = { ...recent, sets: {} };
  const future = workout('2027-01-01');
  const data = Training.analytics([recent, future, older, empty, sameWeight], local('2026-06-05'));
  assert.equal(data.sessions, 3);
  assert.equal(data.sets, 4);
  assert.equal(data.volume, 600 + 660 + 1200 + 880);
  assert.equal(data.minutes, 60);
  assert.equal(data.weeks.length, 8);
  assert.deepEqual(data.weeks.at(-1), { date: '2026-06-01', sessions: 2, sets: 3, volume: 2740 });
  assert.deepEqual(data.groups, [{ name: 'Quadriceps', sets: 3, previousSets: 1, volume: 2740, previousVolume: 600 }]);
  const record = data.records.find(r => r.name === 'Single-leg leg press');
  assert.equal(record.weight, 110);
  assert.equal(record.reps, 8);
  assert.equal(record.estimatedMax, 139.3);
  assert.equal(record.previousEstimatedMax, 120);
  assert.equal(record.trend, 19.3);
  assert.equal(data.records.find(r => r.name === 'Hack squat').estimatedMax, null);
});
