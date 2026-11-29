'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { APP_ID } = require('./app-identity');

function desktopEntry(executable) {
  if (/[\r\n\0=]/.test(executable)) throw new Error('Keep Deskling in a folder without line breaks or equals signs.');
  // Desktop-entry escaping is decoded before Exec argument unquoting.
  const quoted = executable.replace(/%/g, '%%').replace(/["`$\\]/g, char => '\\' + char).replace(/\\/g, '\\\\');
  return `[Desktop Entry]\nType=Application\nName=Deskling\nExec="${quoted}"\nTerminal=false\nHidden=false\nX-GNOME-Autostart-enabled=true\n`;
}

class StartupManager {
  constructor({ app, platform = process.platform, executable = process.execPath, env = process.env, home = os.homedir(), isolated = false }) {
    Object.assign(this, { app, platform, executable, env });
    this.available = app.isPackaged && !isolated && ['win32', 'darwin', 'linux'].includes(platform);
    const config = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(home, '.config');
    this.file = path.join(config, 'autostart', 'deskling.desktop');
  }
  options() { return this.platform === 'win32' ? { path: this.executable, args: [] } : {}; }
  read() {
    if (!this.available) return { available: false, enabled: false, message: 'Available in the installed app. Development and test runs never change startup settings.' };
    if (this.platform === 'linux') {
      let content;
      try { content = fs.readFileSync(this.file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const enabled = !!content && /^Exec=.+$/m.test(content) && !/^Hidden\s*=\s*true\s*$/m.test(content) && !/^X-GNOME-Autostart-enabled\s*=\s*false\s*$/m.test(content);
      return { available: true, enabled, message: 'Your buddy opens after you sign in. Keep Deskling in the same folder, or turn this off and on after moving it.' };
    }
    const settings = this.app.getLoginItemSettings(this.options());
    const pending = this.platform === 'darwin' && settings.status === 'requires-approval';
    return { available: true, enabled: pending || (settings.openAtLogin && settings.executableWillLaunchAtLogin !== false), message: pending ? 'Allow Deskling in System Settings → General → Login Items to finish enabling this.' : 'Your buddy opens after you sign in, including after a restart.' };
  }
  set(enabled) {
    if (typeof enabled !== 'boolean') throw new Error('Choose whether Deskling should start when you sign in.');
    if (!this.available) throw new Error('Startup settings are only available in the installed app.');
    if (this.platform === 'linux') {
      if (enabled) {
        const content = desktopEntry(this.env.APPIMAGE || this.executable);
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        fs.writeFileSync(this.file, content, { mode: 0o600 });
      } else {
        try { fs.unlinkSync(this.file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    } else {
      this.app.setLoginItemSettings({ ...this.options(), openAtLogin: enabled, ...(this.platform === 'win32' ? { enabled, name: APP_ID } : {}) });
    }
    const result = this.read();
    if (result.enabled !== enabled) throw new Error(this.platform === 'darwin' ? 'macOS did not apply this change. Move Deskling to Applications, then add it in System Settings → General → Login Items.' : 'Your system did not apply this change. Check its startup-app settings and try again.');
    return result;
  }
}
module.exports = { StartupManager, desktopEntry };
