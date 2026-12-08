'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Store } = require('../src/store');
const { isHabitDue, summary, mysteryStatus, todayEntries, scheduleLabel } = require('../src/renderer/domain');
const { dueReminders, processReminders } = require('../src/reminders');
const { buildProgress } = require('../src/renderer/progress');
const weekly = { mode: 'weekly', days: [6, 0], start: '2026-12-08' };
function setup(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'deskling-schedules-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  let now = new Date(2026, 11, 8, 9);
  const file = path.join(directory, 'state.json'), options = { now: () => now };
  const store = new Store(file, options); store.nameBuddy('Miso');
  return { store, file, now: () => now, at: day => { now = new Date(`${day}T09:00:00`); }, reopen: () => new Store(file, options) };
}
test('legacy habits stay daily and weekend habits appear only on selected days', () => {
  assert.equal(isHabitDue({}, '2026-12-08'), true);
  for (const day of ['2026-12-08', '2026-12-11', '2026-12-14']) assert.equal(isHabitDue({ schedule: weekly }, day), false);
  for (const day of ['2026-12-12', '2026-12-13', '2026-12-19']) assert.equal(isHabitDue({ schedule: weekly }, day), true);
  assert.equal(scheduleLabel(weekly), 'Every Saturday, Sunday');
});
test('fortnightly habits use calendar weeks across years and daylight-saving transitions', () => {
  const habit = { schedule: { mode: 'fortnightly', days: [0], start: '2026-12-13' } };
  for (const day of ['2026-12-13', '2026-12-27', '2027-01-10']) assert.equal(isHabitDue(habit, day), true);
  for (const day of ['2026-12-06', '2026-12-20', '2027-01-03']) assert.equal(isHabitDue(habit, day), false);
  habit.schedule.start = '2026-03-01';
  assert.equal(isHabitDue(habit, '2026-03-15'), true); assert.equal(isHabitDue(habit, '2026-03-08'), false);
});
test('invalid schedules fail without changing the saved profile', t => {
  const { store } = setup(t), before = store.snapshot();
  for (const schedule of [null, {}, { ...weekly, days: [] }, { ...weekly, days: [7] }, { ...weekly, days: [0, 0] }, { ...weekly, start: '2026-02-30' }, { ...weekly, mode: 'sometimes' }]) {
    assert.throws(() => store.addHabit({ name: 'Read', type: 'checkbox', schedule }));
    assert.deepEqual(store.snapshot(), before);
  }
});
test('rest days cannot be logged or earn coins or gifts; schedules persist on restart', t => {
  const { store, at, now, reopen } = setup(t);
  const habit = store.addHabit({ name: 'Weekend reading', type: 'minutes', goal: 15, schedule: weekly });
  assert.equal(todayEntries(store.snapshot(), now()).length, 0);
  assert.throws(() => store.logProgress(habit.id, 15), /not scheduled/);
  assert.equal(store.snapshot().collection.coins, 0); assert.equal(mysteryStatus(store.snapshot(), now()).available, false);
  assert.deepEqual(reopen().snapshot().habits[0].schedule, weekly);
  at('2026-12-12'); store.logProgress(habit.id, 15);
  assert.equal(mysteryStatus(store.snapshot(), now()).available, true); assert.equal(store.snapshot().collection.coins, 1);
  at('2026-12-14'); store.refreshRewards(); assert.equal(store.snapshot().collection.coins, 1);
});
test('off-days preserve streaks; one missed scheduled day freezes and two reset', t => {
  const { store, at, now } = setup(t);
  const habit = store.addHabit({ name: 'Weekend ritual', type: 'checkbox', schedule: weekly });
  for (const day of ['2026-12-12', '2026-12-13', '2026-12-19']) { at(day); store.logProgress(habit.id, 1); }
  at('2026-12-20'); assert.equal(summary(store.snapshot(), now()).current, 3);
  at('2026-12-25'); assert.equal(summary(store.snapshot(), now()).current, 3); assert.equal(summary(store.snapshot(), now()).frozen, true);
  assert.equal(summary(store.snapshot(), now()).graceDay, '2026-12-20');
  at('2026-12-27'); assert.equal(summary(store.snapshot(), now()).current, 0); assert.ok(summary(store.snapshot(), now()).repair);
});
test('a fortnight between scheduled completions does not break the streak or earn off-day coins', t => {
  const { store, at, now } = setup(t);
  const habit = store.addHabit({ name: 'Call home', type: 'checkbox', schedule: { mode: 'fortnightly', days: [0], start: '2026-12-13' } });
  at('2026-12-13'); store.logProgress(habit.id, 1); at('2026-12-27'); store.logProgress(habit.id, 1);
  assert.equal(summary(store.snapshot(), now()).current, 2); assert.equal(store.snapshot().collection.coins, 2);
});
test('daily habits still make weekdays due when mixed with weekend habits', t => {
  const { store, at, now } = setup(t);
  const daily = store.addHabit({ name: 'Water', type: 'checkbox' });
  const weekend = store.addHabit({ name: 'Read', type: 'checkbox', schedule: weekly });
  at('2026-12-12'); store.logProgress(daily.id, 1); store.logProgress(weekend.id, 1);
  at('2026-12-13'); store.logProgress(daily.id, 1); store.logProgress(weekend.id, 1);
  at('2026-12-16'); assert.equal(summary(store.snapshot(), now()).current, 0);
});
test('changing schedules preserves prior dates, minutes, and today logs when toggling off and back on', t => {
  const { store, at, now, reopen } = setup(t);
  const habit = store.addHabit({ name: 'Journal', type: 'minutes', goal: 15 });
  store.logProgress(habit.id, 10);
  at('2026-12-09'); store.logProgress(habit.id, 5);
  const old = structuredClone(store.snapshot().days['2026-12-08']);
  store.editHabit(habit.id, { name: habit.name, type: 'minutes', goal: 15, schedule: weekly });
  assert.deepEqual(store.snapshot().days['2026-12-08'], old);
  assert.equal(todayEntries(store.snapshot(), now()).length, 0);
  store.editHabit(habit.id, { name: habit.name, type: 'minutes', goal: 15, schedule: { mode: 'daily' } });
  assert.equal(todayEntries(store.snapshot(), now())[0].amount, 5);
  assert.equal(reopen().snapshot().habits[0].scheduleHistory.length, 2);
});
test('unscheduled habits can be edited without a today entry; historical progress keeps old schedules', t => {
  const { store, at, now } = setup(t);
  const habit = store.addHabit({ name: 'Journal', type: 'minutes', goal: 15 }); store.logProgress(habit.id, 15);
  at('2026-12-09'); store.editHabit(habit.id, { name: habit.name, type: 'minutes', goal: 15, schedule: weekly });
  store.editHabit(habit.id, { name: 'Weekend journal', type: 'minutes', goal: 20, schedule: weekly });
  const model = buildProgress(store.snapshot(), habit.id, 'month', 0, now());
  assert.equal(model.points[7].value, 15); assert.equal(model.points[8].untracked, true);
});
test('reminders and queued reminders stay quiet on unscheduled days', t => {
  const { store, at, now } = setup(t);
  const habit = store.addHabit({ name: 'Weekend journal', type: 'checkbox', schedule: weekly, reminder: { mode: 'daily', time: '09:00' } });
  assert.equal(dueReminders(store.snapshot(), now()).length, 0);
  store.enqueueReminder(habit.id, '2026-12-08:540');
  processReminders(store, () => { throw Error('Must stay quiet'); }, now());
  assert.equal(store.snapshot().reminderQueue.length, 0);
  at('2026-12-12'); assert.equal(dueReminders(store.snapshot(), now()).length, 1);
});
