'use strict';
const fs = require('node:fs'), path = require('node:path');
const { localDay, shiftDay } = require('./renderer/domain');

async function runScheduleSmoke({ store, popup, showPopup, broadcast, captureDir }) {
  const original = store.snapshot();
  const run = async code => {
    const result = await popup.webContents.executeJavaScript(`try { ${code} } catch (error) { ({ scheduleError: error.stack }) }`);
    if (result?.scheduleError) throw new Error(result.scheduleError);
    return result;
  };
  const pause = () => new Promise(resolve => setTimeout(resolve, 150));
  const wait = async predicate => { const end = Date.now() + 5000; while (!await run(predicate)) { if (Date.now() > end) throw Error('Schedule UI timed out: ' + predicate); await pause(); } };
  try {
    const fixture = store.snapshot(); fixture.habits = []; fixture.days = {}; fixture.settings.hatched = true;
    store.commit(fixture); broadcast(); showPopup(); await pause();
    const today = localDay(new Date(), fixture.settings.dayStartHour), weekday = new Date(`${today}T12:00:00`).getDay();
    const sunday = shiftDay(today, (7 - weekday) % 7);
    await run(`document.querySelector('#first-habit').click(); document.querySelector('#habit-name').value='Weekend reset'; document.querySelector('[data-type=checkbox]').click(); document.querySelector('#habit-repeat').value='weekly'; document.querySelector('#habit-repeat').dispatchEvent(new Event('change')); document.querySelectorAll('[data-weekday]').forEach(button=>button.setAttribute('aria-pressed','false')); document.querySelector('[data-weekday="6"]').click(); document.querySelector('[data-weekday="0"]').click()`);
    if (!await run("document.querySelector('#schedule-preview').textContent==='Every Saturday, Sunday' && !document.querySelector('#schedule-days').hidden && document.querySelector('#schedule-start-label').hidden")) throw Error('Weekend preview must be readable and hide unnecessary dates');
    await pause(); fs.writeFileSync(path.join(captureDir, 'schedule-weekend-preview.png'), (await popup.webContents.capturePage()).toPNG());
    await run(`document.querySelector('#habit-repeat').value='fortnightly';document.querySelector('#schedule-start').value='${sunday}';document.querySelector('#habit-repeat').dispatchEvent(new Event('change'))`);
    if (!await run("!document.querySelector('#schedule-start-label').hidden && document.querySelector('#schedule-preview').textContent.includes('Every other') && document.querySelector('#schedule-preview').textContent.includes('starting')")) throw Error('Fortnightly preview needs a start date');
    await pause(); fs.writeFileSync(path.join(captureDir, 'schedule-fortnight-preview.png'), (await popup.webContents.capturePage()).toPNG());
    // Save a habit which is definitely not due today, independent of runner date.
    await run(`document.querySelector('#habit-repeat').value='weekly';document.querySelector('#habit-repeat').dispatchEvent(new Event('change'));document.querySelectorAll('[data-weekday]').forEach(button=>button.setAttribute('aria-pressed','false'));document.querySelector('[data-weekday="${(weekday + 1) % 7}"]').click();document.querySelector('#habit-form').requestSubmit()`);
    await wait("!busy && !document.querySelector('#today').hidden");
    if (store.snapshot().habits[0]?.schedule?.days[0] !== (weekday + 1) % 7) throw Error('Schedule must reach the saved store');
    if (!await run("document.querySelectorAll('#habit-list .habit').length===0 && document.querySelector('#empty-description').textContent.includes('Nothing scheduled') && !document.querySelector('#all-habits-toggle').hidden")) throw Error('Rest-day view must keep all habits accessible');
    await run("document.querySelector('#all-habits-toggle').click()");
    if (!await run("!document.querySelector('#all-habits').hidden && document.querySelector('#today').hidden && document.querySelectorAll('.all-habit-row').length===1")) throw Error('All habits must be an isolated editable view');
    await pause(); fs.writeFileSync(path.join(captureDir, 'schedule-all-preview.png'), (await popup.webContents.capturePage()).toPNG());
    await run("document.querySelector('.all-habit-row').click()");
    if (!await run("document.querySelector('#habit-repeat').value==='weekly'")) throw Error('Editor must restore the saved schedule');
    await run("document.querySelector('#habit-repeat').value='daily';document.querySelector('#habit-repeat').dispatchEvent(new Event('change'));document.querySelector('#habit-form').requestSubmit()");
    await wait("!busy && document.querySelectorAll('#habit-list .habit').length===1");
    if (store.snapshot().habits[0].schedule.mode !== 'daily') throw Error('Scheduled habit must be switchable back to daily');
    console.log('SCHEDULE UI CHECK PASSED: weekend and fortnight previews, persistence, rest days, All habits navigation and editing.');
  } finally { store.commit(original); broadcast(); }
}
module.exports = { runScheduleSmoke };
