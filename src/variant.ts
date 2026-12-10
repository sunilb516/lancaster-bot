// Locked variants: a separate .exe for testers with the sites, flows and browsers chosen in the main app.
// They can test, run, use test data, rules, bot setups and proxies - but not add sites or record / edit flows.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { isBrowserChoice } from './browser';
import { configs, flows, rules, sites, variants, variantState } from './store';
import type { BrowserChoice, RunConfig, VariantBuild, VariantDef, VariantProfile } from './types';

/** project folder (the desktop app passes it; the dev server runs from it) */
export const ROOT = path.resolve(process.env.AUTOREG_ROOT ?? process.cwd());
const PROFILES_DIR = path.join(ROOT, 'variants');

export const slugify = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'variant';

export function readProfile(file: string): VariantProfile {
  const p = JSON.parse(fs.readFileSync(file, 'utf8')) as VariantProfile;
  if (p?.format !== 'autoreg-variant' || !Array.isArray(p.flows) || !Array.isArray(p.sites)) throw new Error(`${file} is not a Lancaster Helper variant file`);
  const browsers = (Array.isArray(p.browsers) ? p.browsers : []).filter(isBrowserChoice);
  return { ...p, browsers: browsers.length ? browsers : ['chromium'] };
}

/** The variant this process runs as - null for the full (main) app. */
export const VARIANT: VariantProfile | null = process.env.AUTOREG_VARIANT ? readProfile(path.resolve(process.env.AUTOREG_VARIANT)) : null;

/** the app's name as its users see it (Excel files, reports) */
export const APP_NAME = VARIANT?.name ?? 'Lancaster Helper';

export const allowedBrowser =(b: BrowserChoice) => !VARIANT || VARIANT.browsers.includes(b);
export const defaultBrowser = (): BrowserChoice => VARIANT?.browsers[0] ?? 'chromium';

/** Put the variant's sites and flows in place (every start), plus its rules / bot setups (first start of each build). */
export function seedVariant(v: VariantProfile) {
  sites.saveAll(v.sites);
  const keep = new Set(v.flows.map((f) => f.id));
  for (const f of flows.all()) if (!keep.has(f.id)) flows.remove(f.id);
  for (const f of v.flows) flows.put(f);

  const st = variantState.load();
  if (st.builtAt !== v.builtAt) {
    // rules only on the very first start: after that they are the tester's own
    if (!st.builtAt && v.rules?.length) rules.saveAll(v.rules);
    // bot setups: add the shipped ones that aren't there yet; the tester's edits to existing ones are kept
    const have = new Set(configs.all().map((c) => c.id));
    for (const c of v.configs ?? []) if (!have.has(c.id)) configs.upsert(c);
    variantState.save({ id: v.id, builtAt: v.builtAt });
  }
  // bot setups must stay on this variant's browsers
  for (const c of configs.all()) if (!v.browsers.includes(c.browserChannel)) configs.upsert({ ...c, browserChannel: v.browsers[0] });
}

/** The file baked into a variant .exe, from what was picked on the Variants screen. */
export function makeProfile(def: VariantDef, appVersion: string): VariantProfile {
  const name = def.name.trim();
  if (!name) throw new Error('Give the variant a name');
  const fl = def.flowIds.map((id) => flows.get(id)).filter((f) => !!f);
  if (!fl.length) throw new Error('Pick at least one flow');
  const allSites = sites.all();
  const orphan = fl.find((f) => !allSites.some((s) => s.id === f.siteId));
  if (orphan) throw new Error(`Flow "${orphan.name}" points to a site that no longer exists - pick a site for it on the Flows screen`);
  const siteIds = new Set(fl.map((f) => f.siteId));
  const browsers = [...new Set(def.browsers)].filter(isBrowserChoice);
  if (!browsers.length) throw new Error('Allow at least one browser');
  const flowIds = new Set(fl.map((f) => f.id));
  const cfgs: RunConfig[] = def.configIds
    .map((id) => configs.get(id))
    .filter((c): c is RunConfig => !!c && flowIds.has(c.flowId))
    .map((c) => ({
      ...c,
      browserChannel: browsers.includes(c.browserChannel) ? c.browserChannel : browsers[0],
      // test-data sets are not shipped: such setups generate their data in the variant
      ...(c.dataSource === 'dataset' ? { dataSource: 'generated' as const, datasetId: undefined } : {}),
    }));
  return {
    format: 'autoreg-variant',
    formatVersion: 1,
    id: def.id,
    name,
    slug: slugify(name),
    builtAt: new Date().toISOString(),
    appVersion,
    browsers,
    sites: allSites.filter((s) => siteIds.has(s.id)),
    flows: fl,
    rules: def.includeRules ? rules.all() : undefined,
    configs: cfgs,
  };
}

// ---------- building the .exe (main app, run from the project folder) ----------

/** Building needs the project folder with its dev tools - not available inside a packaged .exe. */
export function buildSupport(): { ok: boolean; reason?: string } {
  if (process.platform !== 'win32') return { ok: false, reason: 'Variant .exe files can only be built on Windows.' };
  const need = ['scripts/build-variant.mjs', 'scripts/build.mjs', 'electron/main.cjs', 'node_modules/electron-builder/package.json', 'node_modules/esbuild/package.json'];
  if (need.every((p) => fs.existsSync(path.join(ROOT, p)))) return { ok: true };
  return {
    ok: false,
    reason: 'This copy of the app can’t build .exe files: that needs the project folder with its build tools (npm install). Download the variant file instead and build it there with: npm run build:variant -- <file>',
  };
}

let current: { id: string; child: ChildProcess } | null = null;
const logs = new Map<string, string[]>();
export const buildLog = (id: string) => logs.get(id) ?? [];
export const buildingId = () => current?.id ?? null;

type Emit = (type: string, data: unknown) => void;

export function startBuild(def: VariantDef, profile: VariantProfile, emit: Emit) {
  if (current) throw new Error('Another variant is being built - wait for it to finish');
  fs.mkdirSync(PROFILES_DIR, { recursive: true });
  const file = path.join(PROFILES_DIR, `${profile.slug}.json`);
  fs.writeFileSync(file, JSON.stringify(profile, null, 2));

  const lines: string[] = [];
  logs.set(def.id, lines);
  const push = (line: string) => {
    lines.push(line);
    if (lines.length > 400) lines.shift();
    emit('variant', { id: def.id, line });
  };
  const setBuild = (b: VariantBuild) => {
    const d = variants.get(def.id);
    if (d) variants.upsert({ ...d, lastBuild: b });
    emit('variant', { id: def.id, build: b });
  };
  setBuild({ at: new Date().toISOString(), status: 'building' });

  // the Electron shell runs this server inside Electron: ELECTRON_RUN_AS_NODE makes its binary act as plain Node,
  // and ELECTRON_NO_ASAR stops it treating .asar files as folders (electron-builder copies default_app.asar)
  const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'build-variant.mjs'), file], {
    cwd: ROOT,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ASAR: '1' },
    windowsHide: true,
  });
  current = { id: def.id, child };
  let exe: string | undefined;
  for (const stream of [child.stdout, child.stderr]) {
    readline.createInterface({ input: stream }).on('line', (l) => {
      const m = /^VARIANT_EXE=(.+)$/.exec(l.trim());
      if (m) exe = m[1];
      else if (l.trim()) push(l);
    });
  }
  let done = false;
  const finish = (err?: string) => {
    if (done) return;
    done = true;
    current = null;
    if (!err && exe && fs.existsSync(exe)) {
      push(`Built ${exe}`);
      setBuild({ at: new Date().toISOString(), status: 'ok', exe });
    } else {
      const last = err || [...lines].reverse().find((l) => /error|failed|cannot|not found/i.test(l)) || 'The build did not produce an .exe - see the log';
      setBuild({ at: new Date().toISOString(), status: 'failed', error: last.slice(0, 400) });
    }
  };
  child.on('error', (e) => finish(e.message));
  child.on('close', (code) => finish(code === 0 ? undefined : `Build exited with code ${code}`));
}

/** Show the built .exe in Explorer. */
export function revealFile(file: string) {
  if (!fs.existsSync(file)) throw new Error('The .exe is no longer there - build it again');
  spawn('explorer.exe', [`/select,"${file}"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
}
