/* Workout prescriptions, timing and reporting shared by the offline phone interface. */
(function (root) {
  'use strict';

  const HOUR = 3600000;
  const MINUTE = 60000;
  const planNames = ['A', 'B', 'C', 'B2'];
  const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

  function requireValue(condition, message) {
    if (!condition) throw new Error(message);
  }

  function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function bounded(value, min, max) {
    return Number.isFinite(value) && value >= min && value <= max;
  }

  function integer(value, min, max) {
    return Number.isSafeInteger(value) && bounded(value, min, max);
  }

  function timestamp(value) {
    return integer(value, 0, 8640000000000000 - HOUR);
  }

  function label(value, limit) {
    requireValue(typeof value === 'string' && value.trim().length > 0 &&
      value.length <= limit && !/[\u0000-\u001f\u007f]/u.test(value), 'Invalid exercise text.');
    return value.trim();
  }

  function exercise(name, sets, minReps, maxReps, group, instructions, alternatives) {
    return { name, sets, minReps, maxReps, group, instructions, alternatives };
  }

  // Keep set counts and rep targets from the original four prescriptions.
  const legs = [
    exercise('Single-leg leg press', 3, 6, 8, 'Quadriceps',
      'Adjust the seat to keep your hips supported. Lower under control, press through the foot and repeat on both sides. Record the load and reps for one side consistently.',
      ['Bilateral leg press', 'Hack squat']),
    exercise('Leg extension', 2, 8, 10, 'Quadriceps',
      'Align your knee with the pivot. Extend smoothly, pause briefly and lower under control.', ['Cable knee extension']),
    exercise('Leg curl', 2, 8, 12, 'Hamstrings',
      'Align your knee with the pivot and keep your hips supported as you curl.', ['Lying leg curl']),
    exercise('Calf raise', 2, 10, 15, 'Calves',
      'Lower your heels slowly, then rise onto the balls of your feet without bouncing.', ['Leg press calf raise'])
  ];
  const chest = exercise('Chest press', 3, 6, 10, 'Chest',
    'Set the handles at chest level. Keep your shoulders supported and press smoothly.', ['Cable chest press']);
  const shoulder = exercise('Shoulder press', 2, 8, 12, 'Shoulders',
    'Keep your back supported. Press overhead through a comfortable range without arching.', ['Cable shoulder press']);
  const triceps = exercise('Triceps pushdown', 2, 10, 12, 'Triceps',
    'Keep your elbows close and extend your forearms without swinging.', ['Cable overhead extension']);
  const shrug = exercise('Cable shrug', 2, 10, 15, 'Trapezius',
    'Stand tall, lift your shoulders straight up, pause and lower slowly.', ['Machine shrug']);
  const pulldown = exercise('Lat pulldown', 3, 8, 12, 'Lats',
    'Brace your torso and pull toward your upper chest without swinging.', ['Assisted pull-up']);
  const row = exercise('Seated row', 3, 8, 12, 'Mid back',
    'Keep your torso still and pull your elbows back. Return slowly.', ['Chest-supported machine row']);
  const curl = exercise('Cable curl', 2, 10, 12, 'Biceps',
    'Keep your upper arms still. Curl and lower the handle smoothly.', ['Machine preacher curl']);
  const face = exercise('Face pull', 2, 12, 15, 'Upper back',
    'With light resistance pull the rope toward your face, separate the ends and return slowly.', ['Reverse pec deck']);

  const defaults = {
    A: [...legs, chest, shoulder, triceps, shrug],
    B: [...legs, pulldown, row, curl, face],
    C: [...legs, chest, { ...pulldown, sets: 2 }, { ...row, sets: 2 }, shrug],
    B2: [...legs, { ...chest, sets: 2 }, pulldown, row, shrug]
  };
  const knownGroups = new Map();
  for (const block of Object.values(defaults)) {
    for (const movement of block) {
      for (const name of [movement.name, ...movement.alternatives]) {
        knownGroups.set(name.toLowerCase(), movement.group);
      }
    }
  }

  function readExercise(raw) {
    let item = raw;
    if (Array.isArray(raw)) {
      requireValue(raw.length === 5 && typeof raw[2] === 'string' && typeof raw[4] === 'string',
        'Invalid legacy exercise.');
      const reps = raw[2].match(/^(\d+)\s*[-–]\s*(\d+)$/u);
      requireValue(reps, 'Invalid repetition range.');
      const name = label(raw[0], 100);
      item = exercise(name, raw[1], Number(reps[1]), Number(reps[2]),
        knownGroups.get(name.toLowerCase()) || 'Other', raw[3], raw[4].split(';').map(a => a.trim()));
    }
    requireValue(isObject(item) && integer(item.sets, 1, 12) && integer(item.minReps, 1, 200) &&
      integer(item.maxReps, item.minReps, 200), 'Invalid sets or repetition target.');
    requireValue(Array.isArray(item.alternatives) && item.alternatives.length <= 10,
      'Invalid list of equipment alternatives.');
    const name = label(item.name, 100);
    const alternatives = item.alternatives.map(s => label(s, 100));
    requireValue(new Set([name, ...alternatives].map(s => s.toLowerCase())).size === 1 + alternatives.length,
      'An exercise and its alternatives need distinct names.');
    return exercise(name, item.sets, item.minReps, item.maxReps, label(item.group, 64),
      label(item.instructions, 600), alternatives);
  }

  // Budget 5 minutes to warm up, 3 to cool down, 45 s per set, 90 s between sets
  // and a further 30 s per station change. The actual session deadline is independent.
  function estimateMinutes(exercises) {
    const sets = exercises.reduce((sum, ex) => sum + ex.sets, 0);
    const seconds = 8 * 60 + sets * 45 + Math.max(0, sets - 1) * 90 + Math.max(0, exercises.length - 1) * 30;
    return Math.ceil(seconds / 60);
  }

  function readBlock(raw) {
    requireValue(Array.isArray(raw) && raw.length >= 1 && raw.length <= 20, 'A session needs 1–20 exercises.');
    const block = raw.map(readExercise);
    const names = block.map(e => e.name.toLowerCase());
    requireValue(new Set(names).size === names.length, 'An exercise appears more than once.');
    requireValue(estimateMinutes(block) <= 60, 'This prescription exceeds the 60-minute budget.');
    return block;
  }

  function validatePlans(raw) {
    requireValue(isObject(raw) && Object.keys(raw).length === planNames.length &&
      planNames.every(name => owns(raw, name)), 'Include the A, B, C and B2 plans.');
    return Object.fromEntries(planNames.map(name => [name, readBlock(raw[name])]));
  }

  const plans = validatePlans(defaults);
  for (const block of Object.values(plans)) {
    for (const item of block) {
      Object.freeze(item.alternatives);
      Object.freeze(item);
    }
    Object.freeze(block);
  }
  Object.freeze(plans);

  function sampleClock() {
    if (!root.NativeClock) return null;
    try {
      const elapsed = Number(root.NativeClock.elapsedMs());
      const boot = Number(root.NativeClock.bootId());
      return integer(boot, 0, Number.MAX_SAFE_INTEGER) && integer(elapsed, 0, Number.MAX_SAFE_INTEGER)
        ? { elapsed, boot } : null;
    } catch {
      return null;
    }
  }

  function start(plan, source = plans, now = Date.now()) {
    requireValue(planNames.includes(plan) && timestamp(now), 'Invalid workout start.');
    const anchor = sampleClock();
    const result = { plan, start: now, sets: {}, exercises: readBlock(source[plan]), restEnd: 0 };
    if (anchor) {
      result.startElapsedMs = anchor.elapsed;
      result.bootId = anchor.boot;
    }
    return result;
  }

  function elapsed(active, now, clock = sampleClock()) {
    requireValue(isObject(active) && timestamp(active.start) && timestamp(now), 'Invalid session time.');
    let value;
    if (clock && Number.isSafeInteger(active.startElapsedMs)) {
      // The elapsed-realtime counter resets on reboot. A changed boot ID closes
      // the old workout even if the device wall clock was reset at the same time.
      value = clock.boot === active.bootId && clock.elapsed >= active.startElapsedMs
        ? clock.elapsed - active.startElapsedMs : HOUR;
    } else {
      const lastObserved = Math.max(active.start, active.lastWallMs ?? active.start);
      value = now < lastObserved ? HOUR : now - active.start;
    }
    return Math.min(HOUR, Math.max(0, active.lastElapsedMs || 0, value));
  }

  function remaining(active, now = Date.now()) {
    return active ? HOUR - elapsed(active, now) : 0;
  }

  function restRemaining(active, now = Date.now()) {
    if (!active || !active.restEnd) return 0;
    const elapsedMs = elapsed(active, now);
    return Math.max(0, Math.min(HOUR, active.restEnd - active.start) - elapsedMs);
  }

  function checkedTime(active, now) {
    const age = elapsed(active, now);
    requireValue(age < HOUR && !owns(active, 'end'), 'The workout has ended.');
    return { lastElapsedMs: age, lastWallMs: now };
  }

  function validLoad(weight, reps) {
    return bounded(weight, 0, 5000) && integer(reps, 1, 200);
  }

  function checkLoad(weight, reps) {
    requireValue(validLoad(weight, reps),
      'Enter a weight from 0 to 5000 lb and a whole number of repetitions from 1 to 200.');
  }

  function saveSet(active, exerciseIndex, setIndex, weight, reps, now = Date.now(), variant) {
    const mark = checkedTime(active, now);
    const block = active.exercises || plans[active.plan];
    requireValue(integer(exerciseIndex, 0, block.length - 1), 'Unknown exercise.');
    const item = block[exerciseIndex];
    requireValue(integer(setIndex, 0, item.sets - 1), 'Unknown set.');
    checkLoad(weight, reps);
    const name = variant ?? item.name;
    requireValue(name === item.name || item.alternatives.includes(name), 'Unknown equipment alternative.');
    const set = { exercise: name, w: weight, r: reps, group: item.group };
    return { ...active, ...mark, sets: { ...active.sets, [exerciseIndex + '-' + setIndex]: set } };
  }

  function rest(active, seconds = 90, now = Date.now()) {
    const mark = checkedTime(active, now);
    requireValue(integer(seconds, 0, 600), 'Choose a rest of up to ten minutes.');
    const restEnd = active.start + Math.min(HOUR, mark.lastElapsedMs + seconds * 1000);
    return { ...active, ...mark, restEnd };
  }

  function finish(active, now = Date.now()) {
    requireValue(!owns(active, 'end'), 'The workout has already ended.');
    const { startElapsedMs, bootId, lastElapsedMs, lastWallMs, ...session } = active;
    const clock = sampleClock();
    const restarted = clock && Number.isSafeInteger(startElapsedMs) && bootId !== clock.boot;
    // The exact shutdown time isn't available. Keep the duration confirmed by
    // the last set or rest instead of counting an early reboot as a full hour.
    const duration = restarted ? lastElapsedMs || 0 : elapsed(active, now, clock);
    return { ...session, end: active.start + duration, restEnd: 0 };
  }

  function normalizeSession(raw, source = plans, completed = true) {
    requireValue(isObject(raw) && planNames.includes(raw.plan) && timestamp(raw.start) && isObject(raw.sets),
      'Invalid workout session.');
    const block = readBlock(raw.exercises ?? source[raw.plan]);
    const session = { plan: raw.plan, start: raw.start, sets: {}, exercises: block, restEnd: 0 };
    if (owns(raw, 'id')) {
      requireValue(typeof raw.id === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(raw.id),
        'Invalid workout identifier.');
      session.id = raw.id.toLowerCase();
    }
    const entries = Object.entries(raw.sets);
    requireValue(entries.length <= block.reduce((sum, item) => sum + item.sets, 0), 'Too many sets.');
    for (const [key, set] of entries) {
      const match = /^(0|[1-9]\d?)-(0|[1-9]\d?)$/u.exec(key);
      requireValue(match && isObject(set), 'Invalid set entry.');
      const item = block[Number(match[1])];
      requireValue(item && Number(match[2]) < item.sets, 'Set is outside the workout prescription.');
      requireValue(set.exercise === item.name || item.alternatives.includes(set.exercise),
        'Set does not match its exercise.');
      const normalized = { exercise: set.exercise, w: set.w, r: set.r, group: item.group };
      if (!validLoad(set.w, set.r)) {
        // The prototype accepted fractional repetitions and uncapped loads. Keep
        // old measurements readable without allowing new sets to use those limits.
        const legacy = !owns(raw, 'exercises') || set.legacyMeasurement === true;
        requireValue(legacy && bounded(set.w, 0, 1e9) && bounded(set.r, Number.MIN_VALUE, 1e9) &&
          set.w * set.r <= 1e9, 'Invalid recorded load or repetitions.');
        normalized.legacyMeasurement = true;
      }
      session.sets[key] = normalized;
    }
    if (completed) {
      requireValue(timestamp(raw.end) && raw.end >= raw.start, 'Invalid workout finish.');
      // Earlier versions left timers running overnight. Keep every set and cap recorded duration.
      session.end = Math.min(raw.start + HOUR, raw.end);
    } else {
      requireValue(!owns(raw, 'end'), 'Completed workout cannot be resumed.');
      if (raw.restEnd != null) {
        requireValue(timestamp(raw.restEnd), 'Invalid rest timer.');
        session.restEnd = Math.min(raw.restEnd, raw.start + HOUR);
      }
      if (owns(raw, 'bootId') || owns(raw, 'startElapsedMs')) {
        requireValue(integer(raw.bootId, 0, Number.MAX_SAFE_INTEGER) &&
          integer(raw.startElapsedMs, 0, Number.MAX_SAFE_INTEGER), 'Invalid monotonic timer.');
        session.bootId = raw.bootId;
        session.startElapsedMs = raw.startElapsedMs;
      }
      if (owns(raw, 'lastElapsedMs') || owns(raw, 'lastWallMs')) {
        requireValue(integer(raw.lastElapsedMs, 0, HOUR) && timestamp(raw.lastWallMs),
          'Invalid saved elapsed time.');
        session.lastElapsedMs = raw.lastElapsedMs;
        session.lastWallMs = raw.lastWallMs;
      }
    }
    return session;
  }

  function midnight(value) {
    const day = new Date(value);
    day.setHours(0, 0, 0, 0);
    return day.getTime();
  }

  // Calendar-day arithmetic also works across daylight saving transitions.
  function addDays(value, delta) {
    const day = new Date(value);
    day.setDate(day.getDate() + delta);
    return day.getTime();
  }

  function monday(value) {
    return addDays(midnight(value), -(new Date(value).getDay() + 6) % 7);
  }

  function dateLabel(value) {
    const day = new Date(value);
    return [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'),
      String(day.getDate()).padStart(2, '0')].join('-');
  }

  function logTime(value) {
    // HTML date inputs represent a local date. ISO instants retain the original offset.
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value)
      ? new Date(value + 'T00:00:00').getTime() : new Date(value).getTime();
  }

  function scheduleSlots(first, end, count, target) {
    const slots = [];
    let day = first;
    while (slots.length < count && day < end) {
      slots.push(day);
      // Two-day weeks have more room for recovery. Use the third day when
      // possible and fall back to one clear rest day for a late-week start.
      const preferred = addDays(day, target === 2 ? 3 : 2);
      day = preferred < end ? preferred : addDays(day, 2);
    }
    return slots;
  }

  function pickPlan(done, target) {
    if (!done.includes('A')) return 'A';
    if (!done.includes('B') && !done.includes('B2')) return target >= 3 ? 'B' : 'B2';
    return 'C';
  }

  function recommend(history, days = 3, wellness = [], now = Date.now(), source = plans) {
    requireValue(days === 2 || days === 3, 'Choose two or three days per week.');
    const today = midnight(now);
    const logged = history.filter(h => h.start <= now && Number.isFinite(h.end) && Object.keys(h.sets).length)
      .sort((a, b) => a.start - b.start);
    const last = logged[logged.length - 1];
    const lastDay = last ? midnight(last.start) : null;
    const recoveredDay = last ? addDays(lastDay, 2) : today;
    const recent = wellness.filter(log => (Number.isFinite(log.sleep) || Number.isFinite(log.fatigue)) &&
      logTime(log.date) <= now && midnight(logTime(log.date)) >= addDays(today, -1))
      .sort((a, b) => logTime(b.date) - logTime(a.date))[0];
    const ease = recent && ((Number.isFinite(recent.sleep) && recent.sleep < 6) || recent.fatigue >= 4);
    const recoveryDay = ease ? addDays(midnight(logTime(recent.date)), 1) : today;
    let weekStart = monday(today);
    let weekEnd = addDays(weekStart, 7);
    let completed = logged.filter(h => h.start >= weekStart && h.start < weekEnd);
    let dayCount = new Set(completed.map(h => midnight(h.start))).size;
    let first = Math.max(today, recoveredDay, recoveryDay);
    // Follow the spacing shown before the first workout, when the week permits it.
    if (days === 2 && dayCount === 1 && addDays(lastDay, 3) < weekEnd) {
      first = Math.max(first, addDays(lastDay, 3));
    }
    let nextWeek = false;
    if (dayCount >= days || first >= weekEnd) {
      nextWeek = true;
      weekStart = weekEnd;
      weekEnd = addDays(weekStart, 7);
      completed = [];
      dayCount = 0;
      first = Math.max(first, weekStart);
    }
    const slots = scheduleSlots(first, weekEnd, days - dayCount, days);
    const capacity = dayCount + slots.length;
    const week = completed.map(h => ({ plan: h.plan, date: dateLabel(h.start), status: 'completed' }));
    const used = completed.map(h => h.plan);
    const pending = slots.map(day => {
      const plan = pickPlan(used, capacity);
      used.push(plan);
      return { plan, date: dateLabel(day), status: 'planned', minutes: estimateMinutes(source[plan]) };
    });
    week.push(...pending);
    const next = pending[0];
    const reasons = [];
    if (nextWeek) reasons.push('Next training week.');
    if (ease && recoveryDay > today) reasons.push('Your recovery log suggests taking today off.');
    if (last && recoveredDay > today) reasons.push('Allow a clear rest day between sessions.');
    if (capacity < days) reasons.push('Fewer training days remain this week; missed sessions move forward without doubling up.');
    if (next.plan === 'B2') reasons.push('B2 covers upper-body push and pull in a two-session week.');
    if (!reasons.length) reasons.push('Next session in your ' + days + '-day rotation.');
    return { plan: next.plan, date: next.date, reason: reasons.join(' '), week };
  }

  function progression(item, history, variant) {
    const name = variant ?? item.name;
    const latest = history.reduce((found, session) => {
      if (found && found.start >= session.start) return found;
      return Object.values(session.sets).some(set => set.exercise === name) ? session : found;
    }, null);
    if (!latest) return 'Choose a load you can control for ' + item.minReps + '–' + item.maxReps + ' reps.';
    const sets = Object.values(latest.sets).filter(set => set.exercise === name);
    const last = sets.map(set => set.w + ' lb × ' + set.r).join(', ');
    const onTarget = sets.length >= item.sets && sets.every(set => set.r >= item.maxReps);
    const sameLoad = sets.every(set => set.w === sets[0].w);
    if (onTarget && sameLoad) {
      return 'Last: ' + last + '. If recovered, try the smallest available load increase and return to ' +
        item.minReps + ' reps.';
    }
    if (sets.some(set => set.r < item.minReps)) {
      return 'Last: ' + last + '. Repeat or reduce the load to reach ' + item.minReps + ' controlled reps.';
    }
    return 'Last: ' + last + '. Keep the load steady and build toward ' + item.sets + ' sets of ' + item.maxReps + '.';
  }

  function estimatedMax(set) {
    if (set.w <= 0 || !integer(set.r, 1, 10)) return null;
    return set.r === 1 ? set.w : Math.round(set.w * (1 + set.r / 30) * 10) / 10;
  }

  function analytics(history, now = Date.now()) {
    const current = monday(now);
    const previous = addDays(current, -7);
    const byGroup = new Map();
    const byName = new Map();
    const byWeek = new Map();
    for (let i = 7; i >= 0; i--) {
      const date = dateLabel(addDays(current, -7 * i));
      byWeek.set(date, { date, sessions: 0, sets: 0, volume: 0 });
    }
    const totals = { sessions: 0, sets: 0, volume: 0, minutes: 0 };
    for (const session of history) {
      const sets = Object.entries(session.sets);
      if (session.start > now || !timestamp(session.end) || !sets.length) continue;
      const week = byWeek.get(dateLabel(monday(session.start)));
      const currentWeek = session.start >= current;
      const previousWeek = session.start >= previous && session.start < current;
      totals.sessions++;
      totals.minutes += Math.min(HOUR, Math.max(0, session.end - session.start)) / MINUTE;
      if (week) week.sessions++;
      for (const [key, set] of sets) {
        const volume = set.w * set.r;
        totals.sets++;
        totals.volume += volume;
        if (week) { week.sets++; week.volume += volume; }
        if (currentWeek || previousWeek) {
          const index = Number(key.split('-')[0]);
          const group = set.group || session.exercises?.[index]?.group ||
            knownGroups.get(set.exercise.toLowerCase()) || 'Other';
          const stats = byGroup.get(group) || { name: group, sets: 0, volume: 0, previousSets: 0, previousVolume: 0 };
          if (currentWeek) { stats.sets++; stats.volume += volume; }
          else { stats.previousSets++; stats.previousVolume += volume; }
          byGroup.set(group, stats);
        }
        const record = byName.get(set.exercise) || { name: set.exercise, weight: -1, reps: 0,
          estimatedMax: null, currentEstimatedMax: null, previousEstimatedMax: null, trend: null };
        if (set.w > record.weight || (set.w === record.weight && set.r > record.reps)) {
          record.weight = set.w;
          record.reps = set.r;
        }
        const estimate = estimatedMax(set);
        if (estimate !== null) {
          record.estimatedMax = Math.max(record.estimatedMax || 0, estimate);
          if (currentWeek) record.currentEstimatedMax = Math.max(record.currentEstimatedMax || 0, estimate);
          if (previousWeek) record.previousEstimatedMax = Math.max(record.previousEstimatedMax || 0, estimate);
        }
        byName.set(set.exercise, record);
      }
    }
    const records = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
    for (const record of records) {
      if (record.currentEstimatedMax !== null && record.previousEstimatedMax !== null) {
        record.trend = Math.round((record.currentEstimatedMax - record.previousEstimatedMax) * 10) / 10;
      }
    }
    totals.minutes = Math.round(totals.minutes * 10) / 10;
    const groups = [...byGroup.values()].sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name));
    return { ...totals, records, groups, weeks: [...byWeek.values()] };
  }

  const api = { plans, validatePlans, normalizeSession, estimateMinutes, start, remaining,
    rest, restRemaining, saveSet, finish, recommend, progression, analytics };
  root.Training = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
