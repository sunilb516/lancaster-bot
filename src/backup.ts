// Whole-app data backup: export everything in the data folder as one file, import it on another machine
// (replacing what's there), or clear it all. The file is gzip-compressed JSON: { kind, format, files: [{ path, data }] }.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DATA_DIR, ensureStore, migrateRules } from './store';
import { LOCAL_SETTINGS_FILE } from './exportFolder';

const KIND = 'auto-reg-backup';
const FORMAT = 1;

/**
 * Not part of the app's data: `variants/` holds the separate data of locked variants started from the source
 * folder, temp files are half-written saves. The "sample data was created" marker stays, so clearing
 * doesn't bring the sample test data back on the next start.
 */
// local-settings.json: this computer's own (export folder); outlook-profiles: the Outlook accounts' browser
// profiles (large, and their sign-ins only work on this PC - sign the accounts in again after an import)
// thumbs: small copies of the Breeders screen's puppy photos (made again when needed)
const SKIP_TOP = new Set(['variants', LOCAL_SETTINGS_FILE, 'outlook-profiles', 'thumbs']);
const KEEP_ON_CLEAR = new Set(['variants', 'sample-data-seeded', LOCAL_SETTINGS_FILE]);
const isTemp = (name: string) => name.endsWith('.tmp');

function walk(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (!rel && SKIP_TOP.has(e.name)) continue;
    if (e.isDirectory()) out.push(...walk(path.join(dir, e.name), r));
    else if (e.isFile() && !isTemp(e.name)) out.push(r);
  }
  return out;
}

export interface BackupInfo {
  exportedAt?: string;
  appVersion?: string;
  files: number;
}

/** Every file of the app's data (sites, flows, bot setups, rules, test data, runs, screenshots, proxy settings…). */
export function exportBackup(appVersion: string): Buffer {
  const files = walk(DATA_DIR).map((p) => ({ path: p, data: fs.readFileSync(path.join(DATA_DIR, p)).toString('base64') }));
  const doc = { kind: KIND, format: FORMAT, appVersion, exportedAt: new Date().toISOString(), files };
  return zlib.gzipSync(Buffer.from(JSON.stringify(doc)));
}

/** A path from a backup file, checked: relative, inside the data folder, no "..", not the variants folder. */
function safeTarget(p: unknown): string {
  if (typeof p !== 'string' || !p || p.length > 300) throw new Error('The backup has an invalid file name');
  const norm = p.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[a-z]:/i.test(norm) || norm.split('/').some((s) => s === '..' || s === '.' || s === '')) throw new Error(`The backup has an invalid file name: ${p}`);
  if (SKIP_TOP.has(norm.split('/')[0])) throw new Error(`The backup has an invalid file name: ${p}`);
  const target = path.resolve(DATA_DIR, norm);
  if (!target.startsWith(path.resolve(DATA_DIR) + path.sep)) throw new Error(`The backup has an invalid file name: ${p}`);
  return target;
}

/** Reads and checks a backup file without changing anything. */
export function readBackup(buf: Buffer): { info: BackupInfo; files: { target: string; data: Buffer }[] } {
  let doc: { kind?: string; format?: number; appVersion?: string; exportedAt?: string; files?: { path: unknown; data: unknown }[] };
  try {
    doc = JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
  } catch {
    throw new Error('This is not a Lancaster Helper backup file');
  }
  if (doc?.kind !== KIND || !Array.isArray(doc.files)) throw new Error('This is not a Lancaster Helper backup file');
  if ((doc.format ?? 0) > FORMAT) throw new Error('This backup was made by a newer version of the app - update this app first');
  const files = doc.files
    // another computer's own settings (its export folder) never replace this one's
    .filter((f) => f.path !== LOCAL_SETTINGS_FILE)
    .map((f) => {
      if (typeof f.data !== 'string') throw new Error('The backup file is damaged');
      return { target: safeTarget(f.path), data: Buffer.from(f.data, 'base64') };
    });
  return { info: { exportedAt: doc.exportedAt, appVersion: doc.appVersion, files: files.length }, files };
}

/** Deletes all of the app's data, then sets up an empty data folder (with the default edge-case rules). */
export function clearAllData() {
  for (const e of fs.readdirSync(DATA_DIR, { withFileTypes: true })) {
    if (KEEP_ON_CLEAR.has(e.name)) continue;
    fs.rmSync(path.join(DATA_DIR, e.name), { recursive: true, force: true });
  }
  ensureStore();
}

/** Replaces all of the app's data with the backup's. The backup is checked in full before anything is deleted. */
export function importBackup(buf: Buffer): BackupInfo {
  const { info, files } = readBackup(buf);
  clearAllData();
  for (const f of files) {
    fs.mkdirSync(path.dirname(f.target), { recursive: true });
    fs.writeFileSync(f.target, f.data);
  }
  ensureStore(); // anything the backup didn't have (e.g. an older backup without the rules file)
  migrateRules(); // a backup from an older version: its rules brought up to date
  return info;
}
