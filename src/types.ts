// ---------- Field mapping ----------

export type FieldType =
  | 'none' // replay the recorded value / plain click
  | 'static' // always use step.value
  | 'email'
  | 'confirmEmail'
  | 'password'
  | 'confirmPassword'
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'eSignature' // "First Last" (the middle name is never included)
  | 'dob' // full date in one input, uses step.format (default MM/DD/YYYY)
  | 'dobMonth'
  | 'dobDay'
  | 'dobYear'
  | 'mobile'
  | 'address1'
  | 'address2'
  | 'city'
  | 'province'
  | 'postalCode'
  | 'jobStatus'
  | 'jobIndustry'
  | 'jobTitle'
  | 'otp'; // verification code sent to this run's email (read from its Temp mail inbox)

export type StepAction = 'goto' | 'click' | 'fill' | 'select' | 'check' | 'uncheck' | 'press' | 'wait';

export interface SelectorSet {
  css: string; // primary selector
  alternates: string[]; // tried in order if primary is not found
  text?: string; // visible text (buttons / links / options)
  role?: string; // aria role (button, link, option...)
  label?: string; // label / aria-label / placeholder - for display + getByLabel fallback
  tag?: string;
  inputType?: string;
}

export interface StepCondition {
  field: FieldType;
  equals: string;
}

export interface Step {
  id: string;
  action: StepAction;
  selector?: SelectorSet;
  url?: string; // goto: path relative to the site URL (or absolute)
  key?: string; // press
  field: FieldType;
  value?: string; // static value / recorded value / wait ms
  format?: string; // dob: MM/DD/YYYY, mobile: ###-###-####, postalCode: A1A1A1, province: code|name
  isSubmit?: boolean; // final submit: dry run stops here; rules are checked after it
  checkRules?: boolean; // check edge-case rules after this step (e.g. a "Next" button)
  optional?: boolean; // missing element does not fail the run
  typeSlowly?: boolean; // type key-by-key (masked inputs)
  when?: StepCondition; // only run when identity[field] === equals
  waitAfterMs?: number;
  note?: string;
}

// ---------- Entities ----------

export interface Site {
  id: string;
  name: string;
  url: string;
}

export interface Flow {
  id: string;
  name: string;
  siteId: string;
  steps: Step[];
  createdAt: string;
  updatedAt: string;
}

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  detect: { kind: 'text' | 'selector'; value: string }; // text supports /regex/flags
  /** end: after the last step of a real run, the bot keeps watching the page for up to timeoutMs for the result */
  checkAfter: 'submit' | 'everyStep' | 'end';
  /**
   * regenerate: new values for `regenerate` fields, then repeat the step
   * retry: repeat the same step as-is after `waitMs` (e.g. "Service unavailable")
   * login: the account was created anyway - click the message's "log in" link, log in with the same
   *        email + password, confirm the "Yes, I'm fit…" prompt, then carry on with the next step
   * acceptTerms: tick every box on the page, click "Continue", keep waiting for the result (end rules)
   * jobInfo: "Time for an information update" - pick job status / industry / title again (this run's values),
   *          click "Continue", then "This information is correct", keep waiting for the result (end rules)
   * clickContinue: click the page's "Continue" button, keep waiting for the result (end rules)
   * success: the run reached its goal (end rules) - when such a rule is on, a run only passes once it shows up
   * pause: the run stops where it is and waits for you (live panel) - e.g. "There was a problem with your registration"
   */
  action: 'regenerate' | 'retry' | 'login' | 'fail' | 'ignore' | 'acceptTerms' | 'jobInfo' | 'clickContinue' | 'success' | 'pause';
  regenerate: FieldType[];
  maxRetries: number;
  timeoutMs: number;
  /** only applies once this other rule has fired earlier in the same run (rule id) */
  onlyAfter?: string;
  /** retry: pause before repeating the step (ms) */
  waitMs?: number;
  /** fail: the run's Temp mail inbox is marked used anyway (the address is burnt, e.g. "account put on hold") */
  markEmailUsed?: boolean;
}

export interface DataSettings {
  /** tempmail: every run gets a new mail.tm inbox (needed to read the verification code); pattern: made-up address */
  emailSource?: 'tempmail' | 'outlook' | 'pattern';
  emailDomain: string;
  emailPattern: string; // tokens: {first} {last} {f} {l} {rand} {n} {yyyy}
  passwordMode: 'fixed' | 'random';
  password: string;
  passwordLength: number;
  minAge: number;
  maxAge: number;
  middleNameChance: number; // 0-100
  address2Chance: number; // 0-100
  mobileMatchProvince: boolean;
  provinces: string[]; // codes; empty = all
  jobStatuses: string[]; // empty = all
  jobIndustries: string[]; // empty = all
  jobTitles: string[]; // empty = all
  comboMode: 'random' | 'cycle';
}

export interface SuccessCheck {
  kind: 'none' | 'urlContains' | 'text' | 'selector';
  value: string;
  timeoutMs: number;
}

export type NetworkMode = 'direct' | 'proxy';

// ---------- Test data entered / imported by the user ----------

export type RecordStatus = 'new' | 'used' | 'failed';

/** One account's worth of data, as typed in or imported from Excel/CSV. */
export interface TestRecord {
  id: string;
  email: string;
  password: string;
  firstName: string;
  middleName: string;
  lastName: string;
  dob: string; // MM/DD/YYYY
  mobile: string; // 10 digits
  address1: string;
  address2: string;
  city: string;
  province: string; // 2-letter code
  postalCode: string; // A1A 1A1
  jobStatus: string; // optional: blank = taken from the bot setup's job combinations
  jobIndustry: string;
  jobTitle: string;
  status: RecordStatus;
  lastError?: string;
  lastBatchId?: string;
  usedAt?: string;
}

export type RecordField = Exclude<keyof TestRecord, 'id' | 'status' | 'lastError' | 'lastBatchId' | 'usedAt'>;

export interface Dataset {
  id: string;
  name: string;
  records: TestRecord[];
  createdAt: string;
  updatedAt: string;
}

export type DataSource = 'generated' | 'dataset';

/** chromium/chrome/msedge/brave = Chromium engine; firefox (Playwright build) / camoufox = Firefox engine */
export type BrowserChoice = 'chromium' | 'chrome' | 'msedge' | 'brave' | 'firefox' | 'camoufox';

export interface RunConfig {
  id: string;
  name: string;
  siteId: string;
  flowId: string;
  count: number;
  concurrency: number;
  headless: boolean;
  slowMoMs: number;
  stepTimeoutMs: number;
  browserChannel: BrowserChoice;
  network?: NetworkMode; // default 'direct'
  success: SuccessCheck;
  data: DataSettings;
  dataSource?: DataSource; // default 'generated'
  datasetId?: string; // when dataSource === 'dataset'
  datasetPick?: 'new' | 'newAndFailed'; // which rows a run may use (default: rows not used yet)
  pacing?: Pacing; // human-like gaps between steps (default: on)
}

/** Random pauses so a run moves at a person's speed instead of instantly. */
export interface Pacing {
  enabled: boolean;
  stepMinMs: number; // pause before each step
  stepMaxMs: number;
  typeMinMs: number; // pause between keystrokes when typing
  typeMaxMs: number;
  afterClickMinMs?: number; // extra pause after Next / Continue / Submit clicks, once the page has settled
  afterClickMaxMs?: number;
}

// ---------- Proxy ----------

export interface ProxySettings {
  protocol: 'http' | 'https' | 'socks5'; // used for lines without a scheme
  list: string; // one proxy per line: host:port:user:pass | user:pass@host:port | scheme://user:pass@host:port ; {session} = random per run
  rotation: 'roundRobin' | 'random';
  freshSession: boolean; // replace "_session-XXXX" / "-session-XXXX" (username or password) with a new random id every run (sticky-session providers)
  rotateUrl: string; // optional "change IP" link called after each run
  rotateWaitMs: number; // wait after calling rotateUrl
  checkExit: boolean; // look up the exit IP/country at the start of each run
  expectCountry: string; // e.g. CA - run fails (tries next proxy) when the exit country differs; empty = any
  saveData: boolean; // proxy runs: don't download images / video / audio / fonts (CAPTCHA providers are never blocked)
}

export interface RunProxyInfo {
  label: string;
  blocked?: number; // media requests skipped to save proxy data
  ip?: string;
  country?: string;
  city?: string;
}

// ---------- Runtime ----------

export interface Identity {
  email: string;
  password: string;
  firstName: string;
  middleName: string;
  lastName: string;
  dob: { yyyy: number; mm: number; dd: number };
  mobile: string; // 10 digits
  address1: string;
  address2: string;
  city: string;
  province: { code: string; name: string };
  postalCode: string; // "A1A 1A1"
  jobStatus: string;
  jobIndustry: string;
  jobTitle: string;
  /** verification code typed in this run (read from the email) */
  otp?: string;
}

export interface FingerprintProfile {
  key: string;
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  locale: string;
  timezoneId: string;
  colorScheme: 'light' | 'dark';
  // what the page reports (stealth.ts) - optional: runs saved before these existed don't have them
  seed?: number; // canvas / WebGL / audio noise of this run
  cores?: number; // navigator.hardwareConcurrency
  memory?: number; // navigator.deviceMemory (GB)
  screen?: { width: number; height: number; availWidth: number; availHeight: number; colorDepth: number };
  gpu?: { vendor: string; renderer: string }; // WebGL unmasked vendor / renderer
  languages?: string[]; // navigator.languages
}

/** Browser details as a website reads them, collected from inside the run's page. */
export interface SeenFingerprint {
  userAgent: string;
  platform?: string;
  language?: string;
  timeZone?: string;
  screen?: string; // "1280x720"
  viewport?: string; // window inner size
  dpr?: number;
  cores?: number;
  colorScheme?: 'light' | 'dark';
  memory?: number;
  gpu?: string; // WebGL renderer
  canvas?: string; // short hash of a test drawing - differs between runs when the canvas noise works
  webdriver?: boolean;
}

export type StepStatus = 'ok' | 'skipped' | 'failed' | 'would-submit' | 'not-reached' | 'rule';

export interface StepLog {
  stepIndex: number;
  action: StepAction;
  field: FieldType;
  status: StepStatus;
  message?: string;
  value?: string;
  ms: number;
}

export type RunStatus = 'pending' | 'running' | 'success' | 'failed' | 'stopped' | 'dry-run-ok';

export type RunMode = 'auto' | 'manual';

/** Live controls for one running iteration (from the app's live panel). */
export type RunCommand =
  | { cmd: 'pause' } // switch to manual, wait before the next step
  | { cmd: 'resume' } // back to automatic from the current step
  | { cmd: 'step' } // run the current step once, stay manual
  | { cmd: 'back' } // move the cursor one step back (manual)
  | { cmd: 'forward' } // skip the current step (manual)
  | { cmd: 'jump'; to: number } // move the cursor to a step (manual)
  | { cmd: 'finish'; result: 'success' | 'failed' } // end this run with a result you decided
  | { cmd: 'restart'; proxy: 'same' | 'next' }; // start this run over in a fresh browser: same proxy, or the next one

export interface ExitIp {
  ip?: string;
  country?: string;
  city?: string;
  region?: string;
  timezone?: string;
}

/** A form control seen on the page when a step failed (for the copyable run report; never its value). */
export interface PageField {
  frame: number; // 0 = main page, 1+ = iframes (see PageDiag.frames)
  tag: string;
  type?: string;
  id?: string;
  name?: string;
  placeholder?: string;
  label?: string; // label / aria-label
  text?: string; // buttons and links
  role?: string;
  visible: boolean;
  shadow?: boolean; // inside a shadow DOM component
}

export interface PageDiag {
  url: string; // without query string
  title: string;
  frames: string[]; // frame URLs without query string, [0] = main page
  fields: PageField[];
  truncated?: boolean;
}

/** An Airbreed breeder a run is done for: after the flow succeeds the run opens this profile. */
export interface BreederTarget {
  id: number;
  name: string;
  url: string; // the breeder's Lancaster Puppies profile link
}

/** A breeder whose run finished successfully (profile visited after the account was made). */
export interface BreederVisit {
  id: string; // breeder id
  name: string;
  url: string;
  at: string;
  batchId: string;
  email?: string;
  /** the number read from the profile's "Call" pop-up; null = the profile has no "Call" button */
  phone?: string | null;
  phones?: string[]; // every number the pop-up listed (phone is the first)
  /** sending it to Airbreed: saved, the portal already had one, or failed (error) */
  sync?: 'saved' | 'already_had_phone' | 'failed';
  syncError?: string;
  portalPhone?: string | null; // the number Airbreed keeps for the breeder after the sync
}

export interface RunResult {
  breeder?: BreederTarget; // breeder runs: the breeder this run is for
  breederVisitedAt?: string; // when its profile was opened (after the account was made)
  /** breeder runs: the phone read from the profile (null = no "Call" button on it) and its sync to Airbreed */
  breederPhone?: { phone: string | null; phones: string[]; sync?: 'saved' | 'already_had_phone' | 'failed'; syncError?: string; portalPhone?: string | null };
  accountMadeAt?: string; // breeder runs: the account was made (the profile visit comes after)
  diag?: PageDiag; // what the page looked like when a step failed
  note?: string; // not an error, but worth knowing (e.g. a dry run that stopped with steps left untested)
  index: number;
  status: RunStatus;
  mode?: RunMode; // manual once someone took over this iteration
  cursor?: number; // step the run is on
  waiting?: boolean; // manual and waiting for you
  manual?: boolean; // someone took over at some point
  handover?: string; // why the bot handed this run to you (e.g. a Press & Hold check)
  exit?: ExitIp; // public IP the run browses from
  stepStartedAt?: string;
  identity?: Identity;
  recordId?: string; // the test-data row this run used (dataset runs)
  fingerprint?: FingerprintProfile;
  seen?: SeenFingerprint; // what the page itself reports (confirms the profile was applied)
  proxy?: RunProxyInfo;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  failedStep?: number;
  screenshot?: string;
  finalUrl?: string;
  log: StepLog[];
}

// ---------- Locked variants (a separate .exe for testers) ----------

/** What the main app remembers about a variant it can build (Variants screen). */
export interface VariantDef {
  id: string;
  name: string; // shown as the app name / window title of the variant
  flowIds: string[]; // the variant gets these flows and the sites they belong to
  browsers: BrowserChoice[]; // browsers the variant may use; the first one is its default
  includeRules: boolean; // ship the current edge-case rules (otherwise the built-in defaults)
  configIds: string[]; // bot setups to ship as a starting point
  createdAt: string;
  updatedAt: string;
  lastBuild?: VariantBuild;
}

export interface VariantBuild {
  at: string;
  status: 'building' | 'ok' | 'failed';
  exe?: string; // full path of the built .exe
  error?: string;
}

/** The file baked into a variant .exe (resources/variant.json). */
export interface VariantProfile {
  format: 'autoreg-variant';
  formatVersion: 1;
  id: string;
  name: string;
  slug: string;
  builtAt: string;
  appVersion: string;
  browsers: BrowserChoice[];
  sites: Site[];
  flows: Flow[];
  rules?: Rule[];
  configs?: RunConfig[];
}

export interface Batch {
  id: string;
  configId?: string;
  configName: string;
  flowId: string;
  flowName: string;
  siteName: string;
  siteUrl: string;
  dryRun: boolean;
  network?: NetworkMode;
  browser?: BrowserChoice;
  datasetId?: string;
  datasetName?: string;
  startedAt: string;
  finishedAt?: string;
  status: 'running' | 'done' | 'stopped';
  /** "Pause batch" pressed: no new run starts, and the runs going now wait for you, until "Resume" */
  paused?: boolean;
  total: number;
  /** a run over breeders picked on the Breeders tab: one run per breeder */
  breeders?: number;
  runs: RunResult[];
}

/** One of your own Outlook.com / Hotmail accounts (Outlook tab): mail is read off Outlook on the web, in its own browser profile. */
export interface OutlookAccount {
  id: string;
  address: string;
  /** DPAPI-encrypted JSON {password} - never sent to the screen */
  secret: string;
  /** new: added, not signed in yet · ready: mail can be read · error: sign in again */
  status: 'new' | 'signing-in' | 'ready' | 'error';
  error?: string;
  signedInAt?: string;
  createdAt: string;
  lastChecked?: string;
  count?: number;
  unseen?: number;
  /** set when a successful run used this address: runs and pickers skip it from then on */
  usedAt?: string;
  usedBy?: string;
}

/** A disposable inbox made on mail.tm (Temp mail tab). */
export interface TempMailAccount {
  /** mail.tm's account id ("gm-<name>" for Guerrilla Mail) */
  id: string;
  /** who runs the inbox: mail.tm (default) or Guerrilla Mail (no password; mail kept about an hour) */
  provider?: 'mailtm' | 'guerrilla';
  /** Guerrilla Mail: when the session (token) was last opened */
  sessionAt?: string;
  address: string;
  password: string;
  /** mail.tm login token (renewed with the password when it expires) */
  token: string;
  createdAt: string;
  lastChecked?: string;
  count?: number;
  unseen?: number;
  /** set when a run (dry or real) that used this inbox succeeded: runs and pickers skip it from then on */
  usedAt?: string;
  /** which run used it, e.g. "Flow test (dry run) #1" */
  usedBy?: string;
}
