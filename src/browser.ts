import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium, firefox, type Browser, type LaunchOptions } from 'playwright';
import type { BrowserChoice } from './types';

export const BROWSERS: { value: BrowserChoice; label: string; engine: 'chromium' | 'firefox'; hint: string }[] = [
  { value: 'chromium', label: 'Bundled Chromium', engine: 'chromium', hint: 'Playwright’s own Chromium' },
  { value: 'chrome', label: 'Google Chrome', engine: 'chromium', hint: 'the Chrome installed on this PC' },
  { value: 'msedge', label: 'Microsoft Edge', engine: 'chromium', hint: 'the Edge installed on this PC' },
  { value: 'brave', label: 'Brave', engine: 'chromium', hint: 'the Brave installed on this PC' },
  { value: 'firefox', label: 'Firefox', engine: 'firefox', hint: 'Playwright’s Firefox build (normal Firefox cannot be automated)' },
  { value: 'camoufox', label: 'Camoufox', engine: 'firefox', hint: 'Firefox-based browser, found in its install folder' },
];

export const isBrowserChoice = (v: unknown): v is BrowserChoice => BROWSERS.some((b) => b.value === v);
export const engineOf = (c: BrowserChoice) => BROWSERS.find((b) => b.value === c)?.engine ?? 'chromium';

const exists = (p?: string | null) => !!p && fs.existsSync(p);
const winPaths = (...rel: string[]) =>
  [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((base) => rel.map((r) => path.join(base!, r)));

/** Camoufox (now also called Camoucat): CAMOUFOX_PATH / CAMOUCAT_PATH, or the newest build fetched by
 *  `camoufox fetch` / `camoucat fetch` (…\camoufox\camoufox\Cache\… or …\camoucat\camoucat\Cache\browsers\…). */
export function findCamoufox(): string | null {
  for (const v of [process.env.CAMOUFOX_PATH, process.env.CAMOUCAT_PATH]) if (exists(v)) return v!;
  const names = ['camoufox', 'camoucat'];
  const exes = names.map((n) => (process.platform === 'win32' ? `${n}.exe` : process.platform === 'darwin' ? `${n[0].toUpperCase()}${n.slice(1)}.app/Contents/MacOS/${n}` : n));
  const roots = names.flatMap((n) =>
    [
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, n, n, 'Cache'),
      process.env.HOME && path.join(process.env.HOME, '.cache', n),
      process.env.HOME && path.join(process.env.HOME, 'Library', 'Caches', n),
    ].filter(Boolean),
  ) as string[];
  const found: string[] = [];
  const walk = (dir: string, depth: number) => {
    for (const exe of exes) if (exists(path.join(dir, exe))) found.push(path.join(dir, exe));
    if (depth <= 0) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) if (e.isDirectory()) walk(path.join(dir, e.name), depth - 1);
  };
  for (const r of roots) walk(r, 4);
  if (!found.length) return null;
  return found.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

/** Brave (Chromium-based): BRAVE_PATH, or its usual install folder (per user or for everyone). */
export function findBrave(): string | null {
  if (exists(process.env.BRAVE_PATH)) return process.env.BRAVE_PATH!;
  const list =
    process.platform === 'win32'
      ? winPaths('BraveSoftware\\Brave-Browser\\Application\\brave.exe')
      : process.platform === 'darwin'
        ? ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser']
        : ['/usr/bin/brave-browser', '/usr/bin/brave', '/snap/bin/brave', '/opt/brave.com/brave/brave'];
  return list.find(exists) ?? null;
}

const safeExe = (fn: () => string) => {
  try {
    return fn();
  } catch {
    return '';
  }
};

/** Which browsers can be launched on this machine (for the UI). */
export function browserAvailability(): Record<BrowserChoice, { ok: boolean; path?: string }> {
  const win = process.platform === 'win32';
  const chromePath = win ? winPaths('Google\\Chrome\\Application\\chrome.exe').find(exists) : undefined;
  const edgePath = win ? winPaths('Microsoft\\Edge\\Application\\msedge.exe').find(exists) : undefined;
  const bundled = safeExe(() => chromium.executablePath());
  const ff = safeExe(() => firefox.executablePath());
  const camou = findCamoufox();
  const brave = findBrave();
  return {
    chromium: { ok: exists(bundled) || !!edgePath || !!chromePath, path: exists(bundled) ? bundled : undefined },
    chrome: { ok: win ? !!chromePath : true, path: chromePath },
    msedge: { ok: win ? !!edgePath : true, path: edgePath },
    brave: { ok: !!brave, path: brave ?? undefined },
    firefox: { ok: exists(ff), path: exists(ff) ? ff : undefined },
    camoufox: { ok: !!camou, path: camou ?? undefined },
  };
}

export function playwrightVersion() {
  // the bundle's own require first (desktop app; resolves next to dist/), then the project folder (dev server)
  const reqs = [typeof require === 'function' ? require : null, createRequire(path.join(process.cwd(), 'noop.js'))];
  for (const req of reqs) {
    try {
      if (req) return JSON.parse(fs.readFileSync(req.resolve('playwright-core/package.json'), 'utf8')).version;
    } catch {}
  }
  return 'unknown';
}

/**
 * Camoufox speaks the Firefox protocol of an older Playwright (its Python wrapper ships 1.62).
 * Newer Playwright sends options Camoufox rejects, so Camoufox is driven by a pinned
 * playwright-core 1.62 copy (package alias "playwright-core-camoufox"); everything else uses ours.
 */
function camoufoxDriver(): typeof firefox | null {
  // CJS bundle (desktop app): the bundle's own require resolves next to dist/; dev server (ESM): resolve from the project folder
  const reqs = [typeof require === 'function' ? require : null, createRequire(path.join(process.cwd(), 'noop.js'))];
  for (const req of reqs) {
    try {
      if (req) return req('playwright-core-camoufox').firefox;
    } catch {}
  }
  return null;
}

const notInstalled =(msg: string) => /Executable doesn't exist|is not found|not found at|install/i.test(msg);

/**
 * Launch the chosen browser.
 * Chromium family: if the bundled Chromium isn't installed (e.g. the .exe was copied to another PC),
 * fall back to Edge, then Chrome. Firefox family: no fallback - a clear error instead.
 */
export async function launchBrowser(choice: string | undefined, launchOpts: LaunchOptions = {}): Promise<Browser> {
  const c: BrowserChoice = isBrowserChoice(choice) ? choice : 'chromium';
  // No permission pop-ups ("Know your location", "Access other apps and services on this device",
  // notifications, camera…): they are answered "Block" automatically instead of stopping the run.
  const opts: LaunchOptions = { ...launchOpts, args: [...(launchOpts.args ?? []), '--deny-permission-prompts', '--disable-notifications'] };

  if (engineOf(c) === 'firefox') {
    const { args: _chromiumArgs, ...rest } = opts; // our extra args are Chromium flags
    const ffOpts: LaunchOptions = {
      ...rest,
      firefoxUserPrefs: {
        'permissions.default.geo': 2,
        'permissions.default.desktop-notification': 2,
        'permissions.default.camera': 2,
        'permissions.default.microphone': 2,
        'permissions.default.xr': 2,
        // no video codec download (OpenH264, ~2 MB a run through the proxy) and no other background updates
        'media.gmp-gmpopenh264.enabled': false,
        'media.gmp-gmpopenh264.autoupdate': false,
        'media.gmp-manager.updateEnabled': false,
        'media.gmp-manager.url': 'data:text/plain,',
        'app.update.enabled': false,
        'extensions.update.enabled': false,
        'browser.safebrowsing.downloads.remote.enabled': false,
        ...rest.firefoxUserPrefs,
      },
    };
    if (c === 'camoufox') {
      const exe = findCamoufox();
      if (!exe) throw new Error('Camoufox not found. Install it (pip install camoufox && camoufox fetch) or set CAMOUFOX_PATH to camoufox.exe.');
      // try the pinned Camoufox-compatible driver first, then our own Playwright
      const drivers = [camoufoxDriver(), firefox].filter(Boolean) as (typeof firefox)[];
      let lastMsg = '';
      for (const drv of drivers) {
        const b = await drv.launch({ ...ffOpts, executablePath: exe });
        // if the driver's protocol doesn't match this Camoufox build, contexts can't open
        try {
          await (await b.newContext()).close();
          return b;
        } catch (e) {
          await b.close().catch(() => {});
          lastMsg = (e as Error).message;
          if (!/Protocol error|not described in this scheme|failed to call method/i.test(lastMsg)) throw e;
        }
      }
      throw new Error(`This Camoufox build (${exe}) doesn't match the Playwright versions in this app (${playwrightVersion()}). Update Camoufox ("camoufox fetch") or use Firefox / Chrome / Edge instead.`);
    }
    try {
      return await firefox.launch(ffOpts);
    } catch (e) {
      if (notInstalled((e as Error).message)) throw new Error('Playwright Firefox is not installed. Run: npx playwright install firefox');
      throw e;
    }
  }

  if (c === 'brave') {
    const exe = findBrave();
    if (!exe) throw new Error('Brave not found. Install Brave (brave.com), or set BRAVE_PATH to brave.exe - or pick another browser.');
    // Brave's own shields / news / rewards pop-ups stay out of the way; it is driven like any Chromium
    return chromium.launch({ ...opts, executablePath: exe, ignoreDefaultArgs: ['--enable-automation'] });
  }

  const first = c !== 'chromium' ? c : undefined;
  const order = [first, ...['msedge', 'chrome'].filter((x) => x !== first)];
  let lastErr: unknown;
  for (const ch of order) {
    try {
      return await chromium.launch({ ...opts, channel: ch, ignoreDefaultArgs: ['--enable-automation'] });
    } catch (e) {
      lastErr = e;
      // only fall back when the browser simply isn't installed
      if (!notInstalled((e as Error).message)) throw e;
    }
  }
  throw lastErr;
}
