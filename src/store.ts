import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Batch, DataSettings, Dataset, Flow, ProxySettings, Rule, RunConfig, Site, TempMailAccount, VariantDef } from './types';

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

// "We found an account with that email." is a toast that shows for a second before the site jumps to log in
const IDENTITY_FAIL_TEXT = "/we couldn['’`]?t verify you|we could not verify you|we found (another|an) account/i";
const DEPOSIT_TEXT = '/choose a deposit|deposit now with no/i';
const DEPOSIT_TITLE =
  "xpath=//*[normalize-space(.)='Deposit' and not(*[normalize-space(.)='Deposit'])][not(ancestor-or-self::button or ancestor-or-self::a or ancestor-or-self::*[@role='button' or @role='link' or @role='tab' or @role='menuitem'])]";
/** earlier default texts of rules: an unchanged one is moved to the current default */
const OLD_RULE_DEFAULTS: Record<string, string[]> = {
  'identity-not-verified': ["/we couldn['’`]?t verify you|we could not verify you|we found another account/i"],
  'choose-deposit': ['/choose a deposit/i'],
};
/** default rules that were dropped: removed from a saved list as long as they were never changed */
const RETIRED_RULES: Record<string, string> = {
  // "Deposit now with no…" now means the run succeeded (see choose-deposit)
  'deposit-now-continue': '/deposit now with no/i',
};

export const defaultRules = (): Rule[] => [
  {
    // checked first: these mean the signup is over, whatever else the page says
    id: 'identity-not-verified',
    name: "We couldn't verify you / We found another account / an account with that email → fail the run",
    enabled: true,
    detect: { kind: 'text', value: IDENTITY_FAIL_TEXT },
    checkAfter: 'submit',
    action: 'fail',
    regenerate: [],
    maxRetries: 0,
    timeoutMs: 2500,
  },
  {
    id: 'service-unavailable',
    name: 'Service unavailable → click again',
    enabled: true,
    detect: { kind: 'text', value: '/service (is )?(temporarily )?unavailable|please try again later/i' },
    checkAfter: 'submit',
    action: 'retry',
    regenerate: [],
    maxRetries: 4,
    timeoutMs: 2500,
    waitMs: 4000,
  },
  {
    // after "Verify my identity": "We've got an issue on our end so we couldn't complete verification. Try again later."
    id: 'verification-issue',
    name: 'Issue on our end, couldn\'t complete verification → click again',
    enabled: true,
    detect: { kind: 'text', value: "/(we['’`]?ve|we have) got an issue on our end|couldn['’`]?t complete (the )?verification/i" },
    checkAfter: 'submit',
    action: 'retry',
    regenerate: [],
    maxRetries: 4,
    timeoutMs: 2500,
    waitMs: 4000,
  },
  {
    // after "Service unavailable" the account often WAS created: the retry then says it already exists
    id: 'account-created-login',
    name: 'Account already created (after "Service unavailable") → log in, continue',
    enabled: true,
    detect: { kind: 'text', value: '/already (an |a )?account|account.{0,40}already (exists|registered)|already registered/i' },
    checkAfter: 'submit',
    action: 'login',
    regenerate: [],
    maxRetries: 1,
    timeoutMs: 2500,
    onlyAfter: 'service-unavailable',
  },
  {
    id: 'email-exists',
    name: 'Email already exists → new email, retry',
    enabled: true,
    detect: { kind: 'text', value: '/(e-?mail).{0,60}(already|exists|taken|in use|registered)|(already|exists|taken|in use|registered).{0,60}e-?mail/i' },
    checkAfter: 'submit',
    action: 'regenerate',
    regenerate: ['email', 'confirmEmail'],
    maxRetries: 3,
    timeoutMs: 2500,
  },
  {
    id: 'mobile-exists',
    name: 'Mobile already in use → new number, retry',
    enabled: false,
    detect: { kind: 'text', value: '/(phone|mobile).{0,60}(already|exists|taken|in use|registered)/i' },
    checkAfter: 'submit',
    action: 'regenerate',
    regenerate: ['mobile'],
    maxRetries: 3,
    timeoutMs: 2500,
  },
  {
    // after "Verify my identity": an "Our Terms" page may come first
    id: 'accept-terms',
    name: 'Our Terms → tick the boxes, click Continue',
    enabled: true,
    detect: { kind: 'text', value: '/select and agree?e? to all.{0,40}terms/i' },
    checkAfter: 'end',
    action: 'acceptTerms',
    regenerate: [],
    maxRetries: 3,
    timeoutMs: 90000,
  },
  {
    // instead of the result: "Time for an information update" → job status / industry / title again
    id: 'job-info-update',
    name: 'Time for an information update → pick the job again, Continue, "This information is correct"',
    enabled: true,
    detect: { kind: 'text', value: '/time for an information/i' },
    checkAfter: 'end',
    action: 'jobInfo',
    regenerate: [],
    maxRetries: 2,
    timeoutMs: 90000,
  },
  {
    // the account exists once the site offers a deposit
    id: 'choose-deposit',
    name: 'Choose a deposit / Deposit now with no… → run succeeded',
    enabled: true,
    detect: { kind: 'text', value: DEPOSIT_TEXT },
    checkAfter: 'end',
    action: 'success',
    regenerate: [],
    maxRetries: 0,
    timeoutMs: 90000,
  },
  {
    // a pop-up titled "Deposit" (its title only - not a "Deposit" button or link somewhere on the page)
    id: 'deposit-popup',
    name: '"Deposit" pop-up → run succeeded',
    enabled: true,
    detect: { kind: 'selector', value: DEPOSIT_TITLE },
    checkAfter: 'end',
    action: 'success',
    regenerate: [],
    maxRetries: 0,
    timeoutMs: 90000,
  },
];

export const defaultDataSettings = (): DataSettings => ({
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
  let have = rules.all();
  const defs = defaultRules();
  const retired = have.filter((r) => RETIRED_RULES[r.id] !== undefined && r.detect?.value === RETIRED_RULES[r.id]);
  if (retired.length) {
    have = have.filter((r) => !retired.includes(r));
    rules.saveAll(have);
  }
  // a default rule whose text you never changed gets the newer default text (and name)
  const stale = have.filter((r) => OLD_RULE_DEFAULTS[r.id]?.includes(r.detect?.value));
  if (stale.length) {
    have = have.map((r) => {
      const d = stale.includes(r) && defs.find((x) => x.id === r.id);
      return d ? { ...r, name: d.name, detect: d.detect } : r;
    });
    rules.saveAll(have);
  }
  if (defs.some((d) => !have.some((r) => r.id === d.id))) {
    const merged = defs.map((d) => have.find((r) => r.id === d.id) ?? d);
    rules.saveAll([...merged, ...have.filter((r) => !defs.some((d) => d.id === r.id))]);
  }
}
export const configs = collection<RunConfig>('configs');
export const variants = collection<VariantDef>('variants');
/** Temp mail tab: inboxes made on mail.tm */
export const tempMails = collection<TempMailAccount>('tempmail');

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
