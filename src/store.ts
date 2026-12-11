import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Batch, BreederVisit, DataSettings, Dataset, Flow, OutlookAccount, ProxySettings, Rule, RunConfig, Site, TempMailAccount, VariantDef } from './types';

// a locked variant started from the source folder (no AUTOREG_DATA) keeps its data apart from the main app's
const variantDataDir = () => path.join('data', 'variants', path.basename(process.env.AUTOREG_VARIANT!).replace(/\.json$/i, ''));
export const DATA_DIR = path.resolve(process.env.AUTOREG_DATA ?? (process.env.AUTOREG_VARIANT ? variantDataDir() : 'data'));
export const FLOWS_DIR = path.join(DATA_DIR, 'flows');
export const RUNS_DIR = path.join(DATA_DIR, 'runs');
export const SHOTS_DIR = path.join(DATA_DIR, 'screenshots');
export const DATASETS_DIR = path.join(DATA_DIR, 'datasets');

for (const d of [DATA_DIR, FLOWS_DIR, RUNS_DIR, SHOTS_DIR, DATASETS_DIR]) fs.mkdirSync(d, { recursive: true });

export const newId = () => Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, data: unknown) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

const safe = (id: string) => {
  if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error('Invalid id');
  return id;
};

// ---------- simple list collections ----------

/** list files and their starting content - recreated by ensureStore() after the data is cleared / imported */
const SEEDS: [string, () => unknown[]][] = [];

/** The data folder's sub-folders, and any list file that's missing (with its defaults, e.g. the edge-case rules). */
export function ensureStore() {
  for (const d of [DATA_DIR, FLOWS_DIR, RUNS_DIR, SHOTS_DIR, DATASETS_DIR]) fs.mkdirSync(d, { recursive: true });
  for (const [file, seed] of SEEDS) if (!fs.existsSync(file)) writeJson(file, seed());
}

function collection<T extends { id: string }>(name: string, seed: () => T[] = () => []) {
  const file = path.join(DATA_DIR, `${name}.json`);
  SEEDS.push([file, seed]);
  if (!fs.existsSync(file)) writeJson(file, seed());
  return {
    all: (): T[] => readJson<T[]>(file, []),
    get: (id: string) => readJson<T[]>(file, []).find((x) => x.id === id),
    saveAll: (items: T[]) => writeJson(file, items),
    upsert(item: T): T {
      const items = readJson<T[]>(file, []);
      const i = items.findIndex((x) => x.id === item.id);
      if (i >= 0) items[i] = item;
      else items.push(item);
      writeJson(file, items);
      return item;
    },
    remove(id: string) {
      writeJson(file, readJson<T[]>(file, []).filter((x) => x.id !== id));
    },
  };
}

/**
 * Built-in edge-case rules. Both messages are toasts that show for a moment only: runs catch them the moment
 * they appear (see installFlashCatcher), not just when the page happens to be looked at.
 */
export const defaultRules = (): Rule[] => [
  {
    id: 'welcome-back',
    name: '"Welcome back" → account created',
    enabled: true,
    detect: { kind: 'text', value: 'Welcome back' },
    checkAfter: 'end',
    action: 'success',
    regenerate: [],
    maxRetries: 0,
    timeoutMs: 30000,
  },
  {
    id: 'account-on-hold',
    name: 'Account put on hold → failed (inbox used)',
    enabled: true,
    detect: { kind: 'text', value: '/account has been put on hold/i' },
    checkAfter: 'everyStep',
    action: 'fail',
    regenerate: [],
    maxRetries: 0,
    timeoutMs: 2000,
    markEmailUsed: true,
  },
  {
    id: 'registration-problem',
    name: 'Problem with your registration → pause for you',
    enabled: true,
    detect: { kind: 'text', value: '/problem with your registration/i' },
    checkAfter: 'everyStep',
    action: 'pause',
    regenerate: [],
    maxRetries: 0,
    timeoutMs: 2000,
  },
  {
    // shown under the name boxes on "Account details" after "Create my account"
    id: 'registration-blocked',
    name: 'Registration blocked → pause for you',
    enabled: true,
    detect: { kind: 'text', value: '/registration blocked/i' },
    checkAfter: 'everyStep',
    action: 'pause',
    regenerate: [],
    maxRetries: 0,
    timeoutMs: 2000,
  },
];

/** the built-in rules of the earlier sign-up form: removed from saved rule lists */
const OLD_DEFAULT_RULE_IDS = new Set([
  'identity-not-verified', 'service-unavailable', 'verification-issue', 'account-created-login', 'email-exists',
  'mobile-exists', 'accept-terms', 'job-info-update', 'choose-deposit', 'deposit-popup', 'deposit-now-continue',
]);

export const defaultDataSettings = (): DataSettings => ({
  emailSource: 'tempmail',
  emailDomain: 'example.com',
  emailPattern: '{first}.{last}.{rand}',
  passwordMode: 'random',
  password: 'Test@12345',
  passwordLength: 12,
  minAge: 19,
  maxAge: 65,
  middleNameChance: 30,
  address2Chance: 25,
  mobileMatchProvince: true,
  provinces: [],
  jobStatuses: [],
  jobIndustries: [],
  jobTitles: [],
  comboMode: 'random',
});

export const sites = collection<Site>('sites');
export const rules = collection<Rule>('rules', defaultRules);
migrateRules();
/**
 * A saved rule list from an older version: rules added since show up (in their default position), unchanged
 * default rules get the newer default text, and dropped default rules are removed. Also run after an import.
 */
export function migrateRules() {
  const have = rules.all();
  const keep = have.filter((r) => !OLD_DEFAULT_RULE_IDS.has(r.id));
  // built-in rules added since: offered once (one you delete later stays deleted)
  const offeredFile = path.join(DATA_DIR, 'rules-offered.json');
  const offered = new Set(readJson<string[]>(offeredFile, []));
  const added = defaultRules().filter((d) => !offered.has(d.id) && !keep.some((r) => r.id === d.id));
  if (keep.length !== have.length || added.length) rules.saveAll([...keep, ...added]);
  const all = new Set([...offered, ...defaultRules().map((d) => d.id)]);
  if (all.size !== offered.size) writeJson(offeredFile, [...all]);
}
export const configs = collection<RunConfig>('configs');
export const variants = collection<VariantDef>('variants');
/** Temp mail tab: inboxes made on mail.tm */
export const tempMails = collection<TempMailAccount>('tempmail');
/** Outlook tab: your own Outlook accounts (passwords and sign-ins encrypted) */
export const outlookAccounts = collection<OutlookAccount>('outlook');
/** Breeders tab: breeders whose run succeeded (account made, then their profile opened) */
export const breederVisits = collection<BreederVisit>('breeder-visits');

/** small state file of a locked variant: which build it was last seeded from */
const VARIANT_STATE_FILE = path.join(DATA_DIR, 'variant-state.json');
export const variantState = {
  load: () => readJson<{ id?: string; builtAt?: string }>(VARIANT_STATE_FILE, {}),
  save: (s: { id: string; builtAt: string }) => writeJson(VARIANT_STATE_FILE, s),
};

// ---------- flows (one file each) ----------

export const flows = {
  all(): Flow[] {
    return fs
      .readdirSync(FLOWS_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson<Flow | null>(path.join(FLOWS_DIR, f), null))
      .filter((f): f is Flow => !!f)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  get: (id: string) => readJson<Flow | null>(path.join(FLOWS_DIR, `${safe(id)}.json`), null),
  save(flow: Flow) {
    flow.updatedAt = new Date().toISOString();
    writeJson(path.join(FLOWS_DIR, `${safe(flow.id)}.json`), flow);
    return flow;
  },
  /** write as-is (keeps updatedAt) - flows shipped inside a locked variant */
  put: (flow: Flow) => writeJson(path.join(FLOWS_DIR, `${safe(flow.id)}.json`), flow),
  remove: (id: string) => fs.rmSync(path.join(FLOWS_DIR, `${safe(id)}.json`), { force: true }),
};

// ---------- test-data sets (one file each) ----------

export const datasets = {
  all(): Dataset[] {
    return fs
      .readdirSync(DATASETS_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson<Dataset | null>(path.join(DATASETS_DIR, f), null))
      .filter((d): d is Dataset => !!d)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  get: (id: string) => readJson<Dataset | null>(path.join(DATASETS_DIR, `${safe(id)}.json`), null),
  save(d: Dataset) {
    d.updatedAt = new Date().toISOString();
    writeJson(path.join(DATASETS_DIR, `${safe(d.id)}.json`), d);
    return d;
  },
  remove: (id: string) => fs.rmSync(path.join(DATASETS_DIR, `${safe(id)}.json`), { force: true }),
};

// ---------- batches (one file each) ----------

export const batches = {
  list(): Omit<Batch, 'runs'>[] & { counts?: Record<string, number> }[] {
    return fs
      .readdirSync(RUNS_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => readJson<Batch | null>(path.join(RUNS_DIR, f), null))
      .filter((b): b is Batch => !!b)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map(({ runs, ...rest }) => ({ ...rest, counts: countStatuses(runs) }));
  },
  get: (id: string) => readJson<Batch | null>(path.join(RUNS_DIR, `${safe(id)}.json`), null),
  save: (b: Batch) => writeJson(path.join(RUNS_DIR, `${safe(b.id)}.json`), b),
  remove: (id: string) => fs.rmSync(path.join(RUNS_DIR, `${safe(id)}.json`), { force: true }),
};

export function countStatuses(runs: { status: string }[]) {
  const c: Record<string, number> = {};
  for (const r of runs) c[r.status] = (c[r.status] ?? 0) + 1;
  return c;
}

// ---------- proxy settings (one object) + rotation cursor ----------

export const defaultProxySettings = (): ProxySettings => ({
  protocol: 'http',
  list: '',
  rotation: 'roundRobin',
  freshSession: true,
  rotateUrl: '',
  rotateWaitMs: 5000,
  checkExit: true,
  expectCountry: 'CA',
  saveData: true,
});

const PROXY_FILE = path.join(DATA_DIR, 'proxy.json');
const PROXY_STATE_FILE = path.join(DATA_DIR, 'proxy-state.json');
export const proxyStore = {
  load: (): ProxySettings => ({ ...defaultProxySettings(), ...readJson<Partial<ProxySettings>>(PROXY_FILE, {}) }),
  save: (s: ProxySettings) => writeJson(PROXY_FILE, s),
  cursor: () => readJson<{ cursor: number }>(PROXY_STATE_FILE, { cursor: 0 }).cursor || 0,
  setCursor: (cursor: number) => writeJson(PROXY_STATE_FILE, { cursor }),
};

// ---------- used fingerprints (never reuse across batches) ----------

const FP_FILE = path.join(DATA_DIR, 'fingerprints-used.json');
export const usedFingerprints = {
  load: () => new Set(readJson<string[]>(FP_FILE, [])),
  save: (s: Set<string>) => writeJson(FP_FILE, [...s]),
  reset: () => writeJson(FP_FILE, []),
};
