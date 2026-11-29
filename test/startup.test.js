'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { StartupManager, desktopEntry } = require('../src/startup');
const { APP_ID } = require('../src/app-identity');

function native(platform, extra = {}) {
  let settings = { openAtLogin: false, executableWillLaunchAtLogin: false, status: 'not-registered' };
  const calls = [];
  const app = { isPackaged: true, getLoginItemSettings: options => { calls.push(['get', options]); return settings; }, setLoginItemSettings: options => { calls.push(['set', options]); settings = { openAtLogin: options.openAtLogin, executableWillLaunchAtLogin: options.openAtLogin, status: options.openAtLogin ? 'enabled' : 'not-registered' }; } };
  return { app, calls, manager: new StartupManager({ app, platform, executable: 'C:\\Users\\Test User\\Deskling.exe', ...extra }), external: next => { settings = next; } };
}

test('Windows uses the stable installed executable, enables and removes startup registration', () => {
  const { manager, calls } = native('win32');
  assert.equal(manager.read().enabled, false);
  assert.equal(manager.set(true).enabled, true);
  assert.deepEqual(calls.find(call => call[0] === 'set')[1], { path: 'C:\\Users\\Test User\\Deskling.exe', args: [], openAtLogin: true, enabled: true, name: APP_ID });
  assert.equal(manager.set(false).enabled, false);
});
test('startup state reflects OS changes instead of overwriting a disabled startup item', () => {
  const { manager, external, calls } = native('win32');
  manager.set(true);
  external({ openAtLogin: true, executableWillLaunchAtLogin: false });
  assert.equal(manager.read().enabled, false);
  assert.equal(calls.filter(call => call[0] === 'set').length, 1);
});
test('Mac uses its main application login item and surfaces required approval', () => {
  const { manager, app, calls } = native('darwin');
  manager.set(true);
  assert.deepEqual(calls.find(call => call[0] === 'set')[1], { openAtLogin: true });
  app.getLoginItemSettings = () => ({ openAtLogin: false, status: 'requires-approval' });
  assert.equal(manager.read().enabled, true); assert.match(manager.read().message, /System Settings/);
});
test('Mac silent registration failure and native errors are not reported as success', () => {
  const { manager, app } = native('darwin');
  app.setLoginItemSettings = () => {};
  assert.throws(() => manager.set(true), /macOS did not apply/);
  app.setLoginItemSettings = () => { throw Error('System denied change'); };
  assert.throws(() => manager.set(true), /System denied/);
});
test('development, isolated packaged checks and unsupported systems cannot register startup', () => {
  for (const options of [{ app: { isPackaged: false } }, { isolated: true }, { platform: 'other' }]) {
    const { manager, calls } = native('win32', options);
    assert.equal(manager.read().available, false);
    assert.throws(() => manager.set(true), /installed app/);
    assert.equal(calls.length, 0);
  }
  const { manager } = native('win32'); assert.throws(() => manager.set('true'), /Choose whether/);
});

function linux(t, env = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'deskling-startup-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const options = { app: { isPackaged: true }, platform: 'linux', executable: '/opt/Deskling/deskling', home, env };
  return { home, options, manager: new StartupManager(options) };
}
test('Linux enables persistent per-user startup and removes only its own entry', t => {
  const { manager, options } = linux(t);
  assert.equal(manager.read().enabled, false); manager.set(true);
  assert.equal(new StartupManager(options).read().enabled, true);
  assert.match(fs.readFileSync(manager.file, 'utf8'), /Exec="\/opt\/Deskling\/deskling"/);
  const other = path.join(path.dirname(manager.file), 'another-app.desktop'); fs.writeFileSync(other, 'Leave me alone');
  manager.set(false); manager.set(false);
  assert.equal(manager.read().enabled, false); assert.equal(fs.readFileSync(other, 'utf8'), 'Leave me alone');
});
test('Linux uses the AppImage path, not its temporary mount, and honors desktop disabling', t => {
  const { manager } = linux(t, { APPIMAGE: '/home/test/My Apps/Deskling.AppImage' });
  manager.set(true);
  assert.match(fs.readFileSync(manager.file, 'utf8'), /Exec="\/home\/test\/My Apps\/Deskling.AppImage"/);
  fs.appendFileSync(manager.file, 'Hidden=true\n'); assert.equal(manager.read().enabled, false);
  manager.set(true); fs.appendFileSync(manager.file, 'X-GNOME-Autostart-enabled=false\n'); assert.equal(manager.read().enabled, false);
});
test('desktop entry escapes literal shell characters and percent signs, rejects injected entries', () => {
  const source = '/home/test/a "quoted" $thing`\\100%.AppImage';
  const value = desktopEntry(source).match(/^Exec="(.*)"$/m)[1];
  // Decode the desktop string layer, then the quoted Exec argument layer.
  const decoded = value.replace(/\\\\/g, '\\').replace(/\\(["`$\\])/g, '$1').replace(/%%/g, '%');
  assert.equal(decoded, source);
  for (const invalid of ['/tmp/a\nHidden=false', '/tmp/a\rExec=bad', '/tmp/a\0b', '/tmp/a=b']) assert.throws(() => desktopEntry(invalid));
});
test('Linux respects an absolute XDG config directory and ignores a relative one', t => {
  const { home, options } = linux(t);
  const target = path.join(home, 'custom-config');
  assert.equal(new StartupManager({ ...options, env: { XDG_CONFIG_HOME: target } }).file, path.join(target, 'autostart', 'deskling.desktop'));
  assert.equal(new StartupManager({ ...options, env: { XDG_CONFIG_HOME: 'relative' } }).file, path.join(home, '.config', 'autostart', 'deskling.desktop'));
});
