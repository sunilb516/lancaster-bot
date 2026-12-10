// Exports are written straight into a folder on this computer (no "Save as" dialog - on a two-monitor setup that
// dialog can open off-screen or behind the always-on-top live panel, so the export seemed to do nothing).
// The folder is a setting of this computer: it lives in local-settings.json, which is not part of a data backup
// and is kept when all data is cleared.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR } from './store';

export const LOCAL_SETTINGS_FILE = 'local-settings.json';
const FILE = path.join(DATA_DIR, LOCAL_SETTINGS_FILE);

/** the user's Downloads folder (or their home folder) */
export function defaultExportFolder() {
  const dl = path.join(os.homedir(), 'Downloads');
  return fs.existsSync(dl) ? dl : os.homedir();
}

function load(): { exportFolder?: string } {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}

export function exportFolder() {
  return load().exportFolder || defaultExportFolder();
}

export function localSettings() {
  return { exportFolder: exportFolder(), defaultFolder: defaultExportFolder() };
}

/** Sets the export folder (created if needed, and checked that files can be written there). Blank = the default. */
export function setExportFolder(input: string) {
  const raw = String(input ?? '').trim().replace(/^"(.*)"$/, '$1');
  if (!raw) {
    fs.writeFileSync(FILE, JSON.stringify({ ...load(), exportFolder: undefined }, null, 2));
    return localSettings();
  }
  if (!path.isAbsolute(raw)) throw new Error('Enter a full folder path, e.g. C:\\Users\\you\\Documents\\Exports');
  const dir = path.resolve(raw);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.lancaster-helper-write-test-${process.pid}`);
    fs.writeFileSync(probe, '');
    fs.rmSync(probe, { force: true });
  } catch (e) {
    throw new Error(`Can't save files in that folder: ${(e as Error).message}`);
  }
  fs.writeFileSync(FILE, JSON.stringify({ ...load(), exportFolder: dir }, null, 2));
  return localSettings();
}

/** Writes an export into the export folder; an existing file of that name is kept ("name (2).xlsx"). */
export function saveExport(filename: string, body: Buffer | string): { path: string; name: string; folder: string } {
  const folder = exportFolder();
  fs.mkdirSync(folder, { recursive: true });
  const ext = path.extname(filename);
  const base = path.basename(filename, ext).replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').trim() || 'export';
  let name = `${base}${ext}`;
  for (let n = 2; fs.existsSync(path.join(folder, name)); n++) name = `${base} (${n})${ext}`;
  const file = path.join(folder, name);
  fs.writeFileSync(file, body);
  return { path: file, name, folder };
}

/** Opens Explorer on a file that was saved into the export folder (selected), or on the folder itself. */
export function showInFolder(file?: string) {
  const folder = exportFolder();
  if (file) {
    const abs = path.resolve(file);
    if (path.dirname(abs) !== path.resolve(folder) || !fs.existsSync(abs)) throw new Error('That file is no longer in the export folder');
    if (process.platform === 'win32') return void spawn('explorer.exe', [`/select,"${abs}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
  }
  const target = file ? path.dirname(path.resolve(file)) : folder;
  fs.mkdirSync(target, { recursive: true });
  const cmd = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(cmd, [target], { detached: true, stdio: 'ignore' }).unref();
}
