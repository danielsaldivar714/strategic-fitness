'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const routines = ['A', 'B', 'C', 'B2'];
  const wellnessUnits = {
    sleep: ['Sleep', 'h'], fatigue: ['Fatigue', '/5'], weight: ['Weight', 'lb'],
    bodyFat: ['Body fat', '%'], protein: ['Protein', 'g'], calories: ['Energy', 'kcal'],
    restingBpm: ['Resting pulse', 'bpm']
  };
  const number = value => Number(value).toLocaleString(undefined, {maximumFractionDigits: 1});
  const dateText = (value, options = {month: 'short', day: 'numeric', year: 'numeric'}) =>
    new Date(typeof value === 'string' && value.length === 10 ? value + 'T12:00:00' : value).toLocaleDateString(undefined, options);
  const localDay = value => {
    const date = new Date(value);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  };
  const dayOf = entry => entry.date.length === 10 ? entry.date : localDay(entry.date);
  const clock = ms => {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  };

  let state, selected, page = 'train', noticeTimeout, healthReadings, selectedByUser = false;
  let todayKey, documentBusy = false, lastFailedExpiry = 0;

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function panel(parent, title) {
    const box = el('section', null, 'panel');
    box.append(el('h2', title));
    parent.append(box);
    return box;
  }
  function button(text, handler, primary = false) {
    const node = el('button', text, primary ? 'primary' : '');
    node.type = 'button';
    node.addEventListener('click', () => run(handler));
    return node;
  }
  function select(label, values, chosen, handler) {
    const node = el('select');
    for (const [value, text] of values) {
      const opt = el('option', text);
      opt.value = value;
      node.append(opt);
    }
    node.value = chosen;
    node.addEventListener('change', () => run(() => handler(node.value)));
    const container = el('label', label);
    container.append(node);
    return container;
  }
  function notify(message) {
    clearTimeout(noticeTimeout);
    $('notice').textContent = message;
    noticeTimeout = setTimeout(() => { $('notice').textContent = ''; }, 6500);
  }
  async function run(action) {
    try { await action(); }
    catch (error) { notify(error.message || 'The change could not be saved.'); }
  }
  function decide(title, body, accept) {
    const dialog = $('decision');
    if (dialog.open) return Promise.resolve(false);
    $('decision-title').textContent = title;
    $('decision-body').textContent = body;
    $('decision-ok').textContent = accept;
    dialog.returnValue = 'cancel';
    return new Promise(resolve => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'accept'), {once: true});
      dialog.showModal();
    });
  }
  function persist(next) {
    FitnessStore.save(next);
    state = next;
  }
  function advice() {
    return Training.recommend(state.history, state.days, state.wellness, Date.now(), state.plans);
  }
  function latestWorkout() {
    return state.history.reduce((latest, item) => !latest || item.end > latest.end ? item : latest, null);
  }
  function show(target, focus = true) {
    page = target;
    document.querySelectorAll('[data-page]').forEach(tab => {
      const current = tab.dataset.page === target;
      if (current) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
      $('page-' + tab.dataset.page).hidden = !current;
    });
    if (target === 'insights') renderInsights();
    if (target === 'train') renderTraining();
    if (target === 'recovery') renderWellHistory();
    if (target === 'data') $('watch-plan').value = selected || advice().plan;
    if (focus) { window.scrollTo(0, 0); $('main').focus({preventScroll: true}); }
  }
  function refresh() {
    show(page, false);
    $('health-export').disabled = !latestWorkout();
  }

  function renderTraining() {
    const content = $('train-content');
    content.replaceChildren();
    const hero = el('section', null, 'hero');
    content.append(hero);
    if (state.active) {
      showActive(content, hero);
      return;
    }
    const rec = advice();
    if (!selectedByUser || !routines.includes(selected)) selected = rec.plan;
    const exercises = state.plans[selected];
    hero.append(el('p', selected === rec.plan ? 'Recommended · ' + dateText(rec.date, {weekday: 'short', month: 'short', day: 'numeric'}) : 'Selected session', 'kicker'),
      el('h2', 'Workout ' + selected, 'hero-title'),
      el('p', exercises.length + ' exercises · ' + Training.estimateMinutes(exercises) + ' min planned · 60 min limit'));
    hero.append(el('p', selected === rec.plan ? rec.reason : 'Scheduled next: Workout ' + rec.plan + ' on ' + dateText(rec.date) + '.', 'sub'));
    const actions = el('div', null, 'actions');
    actions.append(button('Start workout ' + selected, () => {
      persist({...state, active: Training.start(selected, state.plans)});
      refresh();
      $('main').focus();
      notify('Workout started. The 60-minute timer is running.');
    }, true));
    hero.append(actions);
    const schedule = panel(content, 'Weekly schedule');
    schedule.append(select('Training days per week', [['2', '2 days'], ['3', '3 days']], String(state.days), value => {
      persist({...state, days: Number(value)});
      selectedByUser = false;
      renderTraining();
      $('train-content').querySelector('select').focus({preventScroll: true});
      notify('Schedule updated.');
    }));
    const week = el('ol', null, 'schedule-list');
    for (const entry of rec.week) {
      const li = el('li');
      li.append(el('strong', 'Workout ' + entry.plan), el('span', dateText(entry.date, {weekday: 'short', month: 'short', day: 'numeric'}), 'meta'));
      li.append(el('span', entry.status === 'completed' ? 'Completed' : 'Planned', 'meta'));
      week.append(li);
    }
    schedule.append(week);
    const preview = panel(content, 'Exercise plan');
    preview.append(select('Routine', routines.map(r => [r, 'Workout ' + r]), selected, value => {
      selected = value;
      selectedByUser = true;
      renderTraining();
      $('train-content').querySelectorAll('select')[1]?.focus({preventScroll: true});
    }));
    for (const move of exercises) preview.append(exerciseDetails(move));
  }
  function exerciseDetails(move) {
    const detail = el('details', null, 'exercise');
    const summary = el('summary', move.name + ' ');
    summary.append(el('span', move.sets + ' × ' + move.minReps + '–' + move.maxReps + ' reps', 'meta'));
    detail.append(summary, el('p', move.instructions), el('p', move.group + ' · Alternatives: ' + move.alternatives.join(', '), 'hint'));
    return detail;
  }
  function showActive(content, hero) {
    const active = state.active;
    hero.append(el('p', 'Workout ' + active.plan + ' · Time remaining', 'kicker'));
    const countdown = el('h2', '', 'clock hero-title');
    countdown.id = 'clock';
    countdown.setAttribute('role', 'timer');
    hero.append(countdown);
    const total = active.exercises.reduce((sum, exercise) => sum + exercise.sets, 0);
    const logged = Object.keys(active.sets).length;
    const progress = el('progress');
    progress.id = 'session-progress';
    progress.max = total;
    progress.value = logged;
    progress.setAttribute('aria-label', 'Sets logged');
    const count = el('p', logged + ' of ' + total + ' sets logged', 'sub');
    count.id = 'set-count';
    const rest = el('p', '', 'meta');
    rest.id = 'rest-count';
    const actions = el('div', null, 'actions');
    actions.append(button('Rest 90 seconds', () => {
      if (!state.active) return;
      persist({...state, active: Training.rest(state.active, 90)});
      updateClock();
      notify('Rest timer started.');
    }), button('Finish workout', finishEarly));
    hero.append(progress, count, actions, rest);
    const log = panel(content, 'Log your sets');
    active.exercises.forEach((move, index) => {
      const detail = exerciseDetails(move);
      detail.open = index === active.exercises.findIndex((exercise, i) =>
        Array.from({length: exercise.sets}, (_, j) => !active.sets[i + '-' + j]).some(Boolean));
      const tip = el('p', Training.progression(move, state.history), 'hint');
      detail.append(tip);
      for (let j = 0; j < move.sets; j++) appendSet(detail, index, j, move, active.start, tip);
      log.append(detail);
    });
    updateClock();
  }
  function appendSet(detail, index, j, move, start, tip) {
    const form = el('form');
    const box = el('fieldset');
    const key = index + '-' + j;
    const saved = state.active.sets[key];
    const legend = el('legend', 'Set ' + (j + 1) + (saved ? ' · Saved' : ''));
    box.append(legend);
    let variant = saved?.exercise || move.name;
    const variants = [move.name, ...move.alternatives];
    if (variants.length > 1) {
      box.append(select('Equipment / exercise', variants.map(v => [v, v]), variant, v => { variant = v; tip.textContent = Training.progression(move, state.history, v); }));
    }
    const row = el('div', null, 'set-row');
    function measure(label, type, value, minimum) {
      const field = el('label', label);
      const input = el('input');
      input.type = 'number';
      input.required = true;
      input.min = minimum;
      input.max = type === 'decimal' ? '5000' : '200';
      input.step = type === 'decimal' ? 'any' : '1';
      input.inputMode = type;
      input.value = value ?? '';
      field.append(input);
      row.append(field);
      return input;
    }
    const weight = measure('Load (lb)', 'decimal', saved?.w, '0');
    const reps = measure('Reps', 'numeric', saved?.r, '1');
    const save = el('button', saved ? 'Update set' : 'Save set');
    save.type = 'submit';
    row.append(save);
    box.append(row);
    form.append(box);
    detail.append(form);
    form.addEventListener('submit', event => {
      event.preventDefault();
      run(() => {
        if (state.active?.start !== start) throw new Error('This session is closed.');
        if (Training.remaining(state.active) <= 0) { expire(); return; }
        const active = Training.saveSet(state.active, index, j, weight.valueAsNumber, reps.valueAsNumber, Date.now(), variant);
        persist({...state, active});
        legend.textContent = 'Set ' + (j + 1) + ' · Saved';
        save.textContent = 'Update set';
        const count = Object.keys(active.sets).length;
        const bar = $('session-progress');
        bar.value = count;
        $('set-count').textContent = count + ' of ' + bar.max + ' sets logged';
        notify(move.name + ' set ' + (j + 1) + ' saved.');
      });
    });
  }
  function saveFinished() {
    const session = Training.finish(state.active);
    const count = Object.keys(session.sets).length;
    persist({...state, history: count ? [...state.history, session] : state.history, active: null});
    selectedByUser = false;
    refresh();
    return count;
  }
  async function finishEarly() {
    if (!state.active) return;
    const start = state.active.start;
    const hasSets = Object.keys(state.active.sets).length > 0;
    const ok = await decide('Finish workout ' + state.active.plan + '?', hasSets ?
      'Your logged sets will be saved to workout history.' : 'There are no logged sets. Ending the timer will discard this empty session.', 'Finish workout');
    if (ok && state.active?.start === start) {
      saveFinished();
      notify(hasSets ? 'Workout saved.' : 'Empty workout discarded.');
    }
  }
  function expire() {
    if (Date.now() - lastFailedExpiry < 5000) return;
    try {
      const count = saveFinished();
      notify('60-minute limit reached. ' + (count ? 'Logged sets saved.' : 'Empty workout discarded.'));
    } catch (error) {
      lastFailedExpiry = Date.now();
      notify(error.message);
    }
  }
  function updateClock() {
    if (!state?.active) return;
    const time = Training.remaining(state.active);
    if ($('clock')) $('clock').textContent = clock(time);
    if ($('rest-count')) {
      const rest = Training.restRemaining(state.active);
      $('rest-count').textContent = rest > 0 ? 'Rest remaining ' + clock(rest) : '';
    }
    if (time <= 0) expire();
  }

  function renderInsights() {
    const content = $('insights-content');
    content.replaceChildren();
    const stats = Training.analytics(state.history);
    const total = panel(content, 'Training totals');
    const grid = el('dl', null, 'stat-grid');
    for (const [label, value] of [['Workouts', stats.sessions], ['Logged sets', stats.sets], ['Volume (lb × reps)', stats.volume], ['Minutes', stats.minutes]]) {
      const item = el('div');
      item.append(el('dt', label), el('dd', number(value)));
      grid.append(item);
    }
    total.append(grid);
    if (!stats.sets) {
      total.append(el('p', 'Log a set and finish a workout to see your strength and muscle-group trends.', 'empty'));
      return;
    }
    const muscle = panel(content, 'Muscle groups');
    muscle.append(el('p', 'Sets and training volume by primary muscle group this week compared with last week.', 'sub'));
    const maxSets = Math.max(1, ...stats.groups.map(group => group.sets));
    for (const group of stats.groups) {
      const row = el('div', null, 'chart-row');
      const bar = el('progress');
      bar.max = maxSets; bar.value = group.sets;
      bar.setAttribute('aria-label', group.name + ' · ' + group.sets + ' sets this week');
      row.append(el('h3', group.name), el('p', number(group.sets) + ' sets · ' + number(group.volume) + ' lb × reps'), bar,
        el('p', 'Last week: ' + number(group.previousSets) + ' sets · ' + number(group.previousVolume) + ' lb × reps', 'meta'));
      muscle.append(row);
    }
    const trends = panel(content, 'Eight-week training volume');
    const maxVol = Math.max(1, ...stats.weeks.map(week => week.volume));
    for (const week of stats.weeks) {
      const row = el('div', null, 'chart-row');
      const label = 'Week of ' + dateText(week.date, {month: 'short', day: 'numeric'});
      const bar = el('progress');
      bar.setAttribute('aria-label', label + ' · ' + number(week.volume) + ' lb × reps');
      bar.max = maxVol; bar.value = week.volume;
      row.append(el('strong', label), el('p', number(week.sessions) + ' workouts · ' + number(week.sets) + ' sets · ' + number(week.volume) + ' lb × reps', 'meta'), bar);
      trends.append(row);
    }
    const records = panel(content, 'Strength records');
    records.append(el('p', 'Heaviest logged set and estimated one-rep maximum from sets of 1–10 reps. Weekly change compares estimates for the same exercise.', 'sub'));
    const list = el('ul', null, 'clean-list');
    for (const entry of stats.records) {
      const li = el('li');
      li.append(el('strong', entry.name), el('p', number(entry.weight) + ' lb × ' + number(entry.reps) + ' reps'));
      if (entry.estimatedMax != null) li.append(el('p', 'Estimated maximum ' + number(entry.estimatedMax) + ' lb', 'meta'));
      if (entry.trend != null) li.append(el('p', 'Weekly change ' + (entry.trend > 0 ? '+' : '') + number(entry.trend) + ' lb', 'meta'));
      list.append(li);
    }
    records.append(list);
    const past = panel(content, 'Workout history');
    const sessions = [...state.history].sort((a, b) => b.start - a.start);
    let visible = 0;
    const more = button('Show older workouts', appendPage);
    function appendPage() {
      more.remove();
      for (const workout of sessions.slice(visible, visible + 15)) {
        const detail = el('details', null, 'ruled');
        detail.append(el('summary', dateText(workout.start) + ' · Workout ' + workout.plan + ' · ' + Object.keys(workout.sets).length + ' sets'));
        const sets = el('ul', null, 'clean-list');
        for (const set of Object.values(workout.sets)) sets.append(el('li', set.exercise + ' · ' + number(set.w) + ' lb × ' + set.r));
        detail.append(sets);
        past.append(detail);
      }
      visible += 15;
      if (visible < sessions.length) past.append(more);
    }
    appendPage();
  }

  function latestWellness(date) {
    return [...state.wellness].reverse().find(row => dayOf(row) === date);
  }
  function fillCheckIn() {
    const row = latestWellness($('well-date').value);
    for (const field of Object.keys(wellnessUnits)) {
      $('wellness-form').elements.namedItem(field).value = row?.[field] ?? '';
    }
  }
  function saveWellness(event) {
    event.preventDefault();
    run(() => {
      const date = $('well-date').value;
      if (!date || date > localDay(Date.now())) throw new Error('Choose today or an earlier day.');
      const existing = latestWellness(date);
      const row = {date: existing?.date || date};
      for (const field of Object.keys(wellnessUnits)) {
        const input = $('wellness-form').elements.namedItem(field);
        if (input.value !== '') row[field] = Number(input.value);
      }
      if (Object.keys(row).length < 2) throw new Error('Enter at least one measurement.');
      const wellness = existing ? state.wellness.map(old => old === existing ? row : old) : [...state.wellness, row];
      persist({...state, wellness});
      renderWellHistory();
      notify('Check-in saved for ' + dateText(date) + '.');
    });
  }
  function renderWellHistory() {
    const box = $('well-history');
    box.replaceChildren();
    const rows = [...state.wellness].sort((a, b) => b.date.localeCompare(a.date));
    if (!rows.length) {
      box.append(el('p', 'Your saved check-ins will appear here.', 'empty'));
      return;
    }
    for (const [key, metric, unit] of [['weight', 'Body weight', 'lb'], ['bodyFat', 'Body fat', 'percentage points']]) {
      const [last, previous] = rows.filter(row => row[key] != null);
      if (last && previous) {
        const change = last[key] - previous[key];
        box.append(el('p', metric + ' change from ' + dateText(previous.date) + ' to ' + dateText(last.date) +
          ': ' + (change > 0 ? '+' : '') + number(change) + ' ' + unit, 'sub'));
      }
    }
    let visible = 0;
    const more = button('Show older check-ins', appendPage);
    function appendPage() {
      more.remove();
      for (const row of rows.slice(visible, visible + 15)) {
        const detail = el('details', null, 'ruled');
        detail.append(el('summary', dateText(row.date)));
        for (const [key, [name, unit]] of Object.entries(wellnessUnits)) {
          if (row[key] != null) detail.append(el('p', name + ' · ' + number(row[key]) + ' ' + unit));
        }
        if (row.weight > 0 && row.bodyFat != null) {
          detail.append(el('p', 'Estimated lean mass · ' + number(row.weight * (1 - row.bodyFat / 100)) + ' lb'));
        }
        box.append(detail);
      }
      visible += 15;
      if (visible < rows.length) box.append(more);
    }
    appendPage();
  }

  window.healthResult = message => {
    const box = $('health-results');
    box.replaceChildren();
    healthReadings = null;
    $('health-use').hidden = true;
    let data;
    try { data = typeof message === 'string' ? JSON.parse(message) : message; }
    catch { box.append(el('p', String(message), 'sub')); return; }
    if (!data || typeof data !== 'object') return;
    box.append(el('p', data.message || 'Health Connect response received.', 'sub'));
    const readings = {};
    for (const [source, time, metric, convert] of [
      ['sleepHoursLatestSession', 'sleepEnd', 'sleep', v => v],
      ['weightKg', 'weightTime', 'weight', v => v * 2.20462262],
      ['bodyFatPercent', 'bodyFatTime', 'bodyFat', v => v],
      ['restingBpm', 'restingTime', 'restingBpm', v => v]
    ]) {
      if (!Number.isFinite(data[source])) continue;
      const value = Math.round(10 * convert(data[source])) / 10;
      const [label, unit] = wellnessUnits[metric];
      const recorded = data[time] && Number.isFinite(Date.parse(data[time])) ? localDay(data[time]) : null;
      box.append(el('p', label + ' · ' + number(value) + ' ' + unit + (recorded ? ' · ' + dateText(recorded) : '')));
      if (metric === 'sleep' && data.sleepBasis) box.append(el('p', data.sleepBasis, 'meta'));
      if (recorded) readings[metric] = {value, date: recorded};
    }
    if (Object.keys(readings).length) {
      healthReadings = readings;
      $('health-use').hidden = false;
    }
  };
  function useReadings() {
    const chosenDay = $('well-date').value;
    const entries = Object.entries(healthReadings || {}).filter(([, reading]) => reading.date === chosenDay);
    if (!entries.length) {
      notify('Choose a check-in date matching one of the displayed readings.');
      return;
    }
    for (const [field, reading] of entries) $('wellness-form').elements.namedItem(field).value = reading.value;
    notify('Readings for ' + dateText(chosenDay) + ' added to the form. Save the check-in to keep them.');
  }
  function nativeCall(bridge, method, ...args) {
    if (!window[bridge] || typeof window[bridge][method] !== 'function') {
      throw new Error('This device integration is unavailable.');
    }
    window[bridge][method](...args);
  }
  async function exportHealth() {
    const latest = latestWorkout();
    if (!latest) throw new Error('Finish a workout before sharing it.');
    if (await decide('Share workout with Health Connect?', 'Share the strength session from ' +
      dateText(latest.start) + ' and its duration with Health Connect. Apps with access can read the session.', 'Share session')) {
      nativeCall('NativeHealth', 'writeSession', latest.start, latest.end);
    }
  }
  window.watchResult = message => { $('watch-status').textContent = String(message); };
  window.watchWorkout = (id, payload) => {
    try {
      if (!state) return;
      const session = Training.normalizeSession({...((typeof payload === 'string') ? JSON.parse(payload) : payload), id}, state.plans, true);
      const existing = state.history.find(item => item.id === session.id);
      if (!existing || JSON.stringify(existing) !== JSON.stringify(session)) {
        const imported = {...state, history: [session], active: null, wellness: []};
        const next = FitnessStore.merge(state, imported);
        persist(next);
        if (page === 'insights' || (page === 'train' && !state.active)) refresh();
        $('health-export').disabled = false;
      }
      nativeCall('NativeWatch', 'ack', id);
      window.watchResult('Received workout ' + session.plan + ' from ' + dateText(session.start) + '.');
    } catch (error) { window.watchResult('Workout is still on the watch. ' + error.message); }
  };

  async function withDocument(action) {
    if (documentBusy) throw new Error('Finish the current file operation first.');
    documentBusy = true;
    try { await action(); }
    finally { documentBusy = false; }
  }
  async function encryptedBackup(create) {
    const field = $('backup-password');
    const passphrase = field.value;
    if (passphrase.length < 12 || passphrase.length > 256) throw new Error('Enter a passphrase of 12–256 characters.');
    field.value = '';
    if (create) {
      await FitnessStore.backup(passphrase);
      notify('Encrypted backup saved.');
    } else {
      await mergePreview(await FitnessStore.readBackup(passphrase));
    }
  }
  async function mergePreview(incoming) {
    FitnessStore.merge(state, incoming);
    const summary = 'The file contains ' + incoming.history.length + ' completed workouts, ' +
      incoming.wellness.length + ' check-ins' + (incoming.active ? ' and an unfinished workout.' : '.') +
      ' Matching sessions and check-ins are combined. Your existing entries take priority.';
    if (await decide('Merge backup?', summary, 'Merge records')) {
      persist(FitnessStore.merge(state, incoming));
      selectedByUser = false;
      fillCheckIn();
      refresh();
      notify('Backup merged.');
    }
  }
  function exchangePlan(plans) {
    return {format: 'strategic-fitness-plan', version: 1, plans};
  }
  async function exportHistory() {
    if (!await decide('Export workout history?', 'This readable file includes your workout dates, sets, exercise names and routine instructions. Anyone with the file can read it.', 'Choose file location')) return;
    const output = {
      format: 'strategic-fitness-history', version: 1, units: {load: 'lb', timestamps: 'Unix milliseconds'},
      history: state.history, plans: state.plans,
      planUpdateInstructions: 'Return the planUpdateTemplate as a JSON object, replacing its plans with the updated A, B, C and B2 routines. Keep field types and exercise instructions. Allow 5 min to warm up, 3 min to cool down, 45 seconds per set, 90 seconds between sets and 30 seconds between exercises. Each routine must fit within 60 minutes.',
      planUpdateTemplate: exchangePlan(state.plans)
    };
    await FitnessStore.exportHistory(JSON.stringify(output));
    notify('Workout history exported.');
  }
  async function importPlan(text) {
    if (state.active) throw new Error('Finish the current workout before changing plans.');
    if (typeof text !== 'string' || text.length > 256 * 1024) throw new Error('Plan JSON must be 256 KiB or smaller.');
    let parsed;
    try { parsed = JSON.parse(text); }
    catch { throw new Error('Invalid JSON. Paste the plan object without Markdown fences.'); }
    if (parsed?.format !== 'strategic-fitness-plan' || parsed.version !== 1) throw new Error('Expected a strategic-fitness-plan file, version 1.');
    const plans = Training.validatePlans(parsed.plans);
    const preview = routines.map(name => name + ' · ' + Training.estimateMinutes(plans[name]) + ' min: ' +
      plans[name].map(move => move.name + ' (' + move.sets + ' × ' + move.minReps + '–' + move.maxReps + ')').join(', ')).join('\n\n');
    if (await decide('Replace exercise plans?', preview, 'Apply all four plans')) {
      if (state.active) throw new Error('Finish the current workout before changing plans.');
      persist({...state, plans});
      $('plan-json').value = '';
      selectedByUser = false;
      refresh();
      notify('Updated workout plans saved.');
    }
  }
  window.handleSystemBack = () => {
    if ($('decision').open) { $('decision').close('cancel'); return true; }
    if (page !== 'train' && state) { show('train'); return true; }
    return false;
  };
  function connect() {
    for (const [id, action] of [
      ['health-connect', () => nativeCall('NativeHealth', 'connect')],
      ['health-refresh', () => nativeCall('NativeHealth', 'sync')],
      ['health-settings', () => nativeCall('NativeHealth', 'manage')],
      ['health-use', useReadings], ['health-export', exportHealth],
      ['watch-send', () => {
        const plan = $('watch-plan').value;
        nativeCall('NativeWatch', 'sendPlan', JSON.stringify({plan, exercises: state.plans[plan]}));
      }],
      ['watch-receive', () => nativeCall('NativeWatch', 'refresh')],
      ['backup-create', () => withDocument(() => encryptedBackup(true))],
      ['backup-open', () => withDocument(() => encryptedBackup(false))],
      ['legacy-open', () => withDocument(async () => mergePreview(await FitnessStore.readLegacy()))],
      ['history-export', () => withDocument(exportHistory)],
      ['plan-open', () => withDocument(async () => {
        if (state.active) throw new Error('Finish the current workout before changing plans.');
        await importPlan(await FitnessStore.readPlan());
      })],
      ['plan-paste', () => importPlan($('plan-json').value)]
    ]) $(id).addEventListener('click', () => run(action));
  }
  try {
    state = FitnessStore.load();
    todayKey = localDay(Date.now());
    $('today').textContent = dateText(todayKey, {weekday: 'long', month: 'long', day: 'numeric'});
    $('well-date').value = todayKey;
    $('well-date').max = todayKey;
    $('well-date').addEventListener('change', fillCheckIn);
    $('wellness-form').addEventListener('submit', saveWellness);
    fillCheckIn();
    for (const name of routines) $('watch-plan').append(el('option', name));
    document.querySelectorAll('[data-page]').forEach(tab => tab.addEventListener('click', () => show(tab.dataset.page)));
    connect();
    document.querySelector('.skip').addEventListener('click', event => {
      event.preventDefault();
      $('main').focus();
    });
    refresh();
    if (window.NativeWatch) run(() => nativeCall('NativeWatch', 'refresh'));
    setInterval(() => {
      const day = localDay(Date.now());
      if (todayKey !== day) {
        if ($('well-date').value === todayKey && page !== 'recovery') {
          $('well-date').value = day;
          fillCheckIn();
        }
        todayKey = day;
        $('well-date').max = day;
        $('today').textContent = dateText(day, {weekday: 'long', month: 'long', day: 'numeric'});
        if (page === 'train' && !state.active) renderTraining();
      }
      updateClock();
    }, 500);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) updateClock(); });
  } catch (error) {
    document.querySelectorAll('main > section, nav').forEach(section => { section.hidden = true; });
    $('boot-error').textContent = 'Unable to open your workout data. ' + (error.message || 'Close and reopen the app to retry.');
    $('boot-error').hidden = false;
    if (window.FitnessStore?.hasLegacyRecovery?.()) {
      $('recovery-tools').hidden = false;
      $('legacy-recover').addEventListener('click', () => run(() => withDocument(async () => {
        if (!await decide('Save original private records?', 'This readable recovery file can include workout history and health measurements. Anyone with access to the chosen location can read it.', 'Choose private location')) return;
        await FitnessStore.exportLegacyRecovery();
        $('legacy-continue').disabled = false;
        notify('Original records saved and verified.');
      })));
      $('legacy-continue').addEventListener('click', () => run(async () => {
        if (!await decide('Continue with encrypted storage?', 'Salvage valid records, then remove the earlier plaintext entries from this device. Keep the verified recovery file to repair any remaining records.', 'Continue')) return;
        FitnessStore.continueAfterLegacyRecovery();
        location.reload();
      }));
    }
  }
})();
