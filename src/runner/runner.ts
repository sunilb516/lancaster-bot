import path from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright';
import { launchBrowser } from '../browser';
import { CHOICE_FIELDS, FIELD_TYPES, LEGACY_FIELD_TYPES } from '../catalog';

/** "Email", "First name"… for messages (the recorded caption for fields of no known kind) */
const fieldName = (s: Step) =>
  (s.field !== 'none' && s.field !== 'static' ? [...FIELD_TYPES, ...LEGACY_FIELD_TYPES].find((f) => f.value === s.field)?.label.replace(/\s*\(.*\)$/, '') : undefined) ||
  s.selector?.label?.trim() ||
  'recorded';
import { acceptTerms, clickContinue, logInInstead, updateJobInfo } from './recovery';
import { hitRotateUrl, trimTraffic, lookupExit, parseProxyList, pickProxy, recentExitIps, type PwProxy } from '../proxy';
import { batches, newId, SHOTS_DIR, usedFingerprints } from '../store';
import { recordToIdentity } from '../dataset';
import type { Batch, BreederTarget, DataSettings, ExitIp, SeenFingerprint, Flow, NetworkMode, Pacing, ProxySettings, Rule, RunCommand, RunConfig, RunResult, Site, Step, StepLog, TestRecord } from '../types';

export const defaultPacing = (): Pacing => ({ enabled: true, stepMinMs: 600, stepMaxMs: 1600, typeMinMs: 10, typeMaxMs: 30, afterClickMinMs: 1500, afterClickMaxMs: 3500 });
/** setups saved with the old (slow) default typing speed get the new fast default */
export function withPacingDefaults(p?: Partial<Pacing>): Pacing {
  const out = { ...defaultPacing(), ...p };
  if (out.typeMinMs === 60 && out.typeMaxMs === 170) Object.assign(out, { typeMinMs: defaultPacing().typeMinMs, typeMaxMs: defaultPacing().typeMaxMs });
  return out;
}

/** Buttons that send a form page to the site ("Next", "Continue", "Create account"…): give the site time to process. */
const PAGE_BUTTON = /^(next|continue|proceed|submit|save|confirm|verify|sign ?up|register|create|join|finish|complete|get started)\b/i;

/**
 * Flows recorded before dropdowns were recorded as one step contain the option the person clicked as
 * a separate step, right before or after the dropdown box's own step. The dropdown step now opens,
 * searches and picks the run's value itself, so that leftover click is skipped.
 */
export function isStrayOptionClick(steps: Step[], i: number) {
  const s = steps[i];
  if (s.action !== 'click' || s.field !== 'none' || !/^(option|menuitem|menuitemradio|treeitem)$/.test(s.selector?.role ?? '')) return false;
  const isDropdown = (x?: Step) => !!x && (x.action === 'fill' || x.action === 'select') && (x.selector?.role === 'combobox' || CHOICE_FIELDS.includes(x.field));
  return isDropdown(steps[i - 1]) || isDropdown(steps[i + 1]);
}

/**
 * The step a dry run stops at: the LAST step marked as submit. Earlier "submit" clicks
 * (e.g. a "Join now" button that only opens the sign-up form) are performed normally.
 */
export function finalSubmitIndex(steps: Step[]) {
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i].isSubmit) return i;
  return -1;
}

const between = (min: number, max: number) => Math.round(min + Math.random() * Math.max(0, max - min));
/** a "fail the run" rule fired: the run ends as failed right away (never handed over), the batch carries on */
class RuleFailure extends Error {
  constructor(
    message: string,
    readonly rule?: Rule,
  ) {
    super(message);
  }
}
/** "Restart run" from the live panel: ends this attempt; the run starts over in a fresh browser. */
class RestartRun extends Error {
  constructor(
    public proxy: 'same' | 'next',
    public why = 'restarted by you',
  ) {
    super(why);
  }
}
/** "Join Now" clicked twice and the "Join" pop-up never opened: the run starts over (same proxy) up to this many times */
const MAX_JOIN_RESTARTS = 3;
const ruleFailure = (r: Rule) => new RuleFailure(`Rule "${r.name}" triggered`, r);
import { installFlashCatcher } from './executor';
import { resendCode, resolve, signedInHeader, tooManyAttemptsShown, wrongCodeShown } from './executor';
import { collectPageDiag, describeSelector, detectHumanCheck, detectRule, dismissConsentBanner, executeStep, handleProvinceGate, isEndRule, JOIN_BUTTON, PROVINCE_GATE_CHOICE, waitForJoinOpened, matchRuleNow, waitForPageReady, watchNetwork, type StepSignal } from './executor';
import { fitToExit, localTimeZone, nextFingerprint } from './fingerprint';
import { stealthScript } from './stealth';
import { conditionValue, generateIdentity, regenerateFields } from './identity';
import { otpOverridden, waitForOtp } from '../otp';
import { createOne } from '../tempmail';
/** a US number as +1XXXXXXXXXX (null when it isn't 10 digits) */
function usPhone(s: string) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return d.length === 10 ? `+1${d}` : null;
}

/** Breeder profile: press its "Call" button and read the numbers from the "Phone details" pop-up
 *  (its tel:/sms: links, or the numbers written in it). hasCall false = the profile has no "Call" button. */
/** The breeder profile's "Call" button, once it shows (null = none within `waitMs`). */
async function findCallButton(page: Page, waitMs = 8000, stop?: () => boolean) {
  const call = page
    .getByRole('button', { name: /^\s*call\s*$/i })
    .or(page.locator('a:not([href^="tel:"]):not([href^="sms:"])').filter({ hasText: /^\s*call\s*$/i }))
    .first();
  for (const until = Date.now() + waitMs; Date.now() < until && !stop?.(); ) {
    if (await call.isVisible().catch(() => false)) return call;
    await page.waitForTimeout(300);
  }
  return null;
}

async function readBreederPhone(page: Page, waitMs = 8000): Promise<{ hasCall: boolean; phones: string[] }> {
  const call = await findCallButton(page, waitMs);
  if (!call) return { hasCall: false, phones: [] };
  await call.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  await call.click({ timeout: 6000 }).catch(() => call.evaluate((el) => (el as HTMLElement).click()));
  const links = page.locator('a[href^="tel:"], a[href^="sms:"]');
  const phones: string[] = [];
  const add = (s: string) => {
    const p = usPhone(s);
    if (p && !phones.includes(p)) phones.push(p);
  };
  for (const end = Date.now() + 10_000; Date.now() < end && !phones.length; ) {
    const hrefs = await links.evaluateAll((els) => els.map((e) => e.getAttribute('href') || '')).catch(() => [] as string[]);
    for (const h of hrefs) add(h.replace(/^(tel|sms):/i, '').split(/[?;,]/)[0]);
    if (!phones.length) {
      const text = await page.locator('[role="dialog"]:visible').allInnerTexts().catch(() => [] as string[]);
      for (const m of text.join('\n').match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g) ?? []) add(m);
    }
    if (!phones.length) await page.waitForTimeout(400);
  }
  await page.keyboard.press('Escape').catch(() => {}); // close the pop-up
  return { hasCall: true, phones };
}

import { claimMailbox, findMailbox, primeMailbox, holdMailbox as holdInbox, isClaimed, markMailboxUsed as markInboxUsed, releaseMailbox as releaseInbox, sourceLabel, type MailSource } from '../mailboxes';

export type Emit = (type: string, data: unknown) => void;

/** how long a browser may take to start before the batch gives up on it */
const LAUNCH_TIMEOUT_MS = 120_000;

export interface StartOptions {
  flow: Flow;
  site: Site;
  rules: Rule[];
  config: Omit<RunConfig, 'id' | 'name'> & { id?: string; name?: string };
  dryRun: boolean;
  network?: NetworkMode; // default 'direct'
  proxy?: ProxySettings; // required when network === 'proxy'
  /** test-data rows to use, one per run (instead of generated identities) */
  records?: TestRecord[];
  dataset?: { id: string; name: string };
  /** dry runs: keep the finished run's window open up to this long (until it's closed or Stop is pressed) */
  keepOpenMs?: number;
  /** self-test only: the "wait longer for the page" time (normally 45 s or more) */
  longWaitMs?: number;
  /** breeder runs: one run per breeder; after the flow succeeds the run opens that breeder's profile */
  breeders?: BreederTarget[];
  /** called when a breeder run succeeded (its profile was opened) */
  onBreederDone?: (breeder: BreederTarget, batchId: string, email: string | undefined, phone?: RunResult['breederPhone']) => void;
  /** breeder runs: send the number read from the profile to Airbreed (throws when it can't be saved) */
  syncPhone?: (breeder: BreederTarget, phone: string) => Promise<{ result: 'saved' | 'already_had_phone'; phone_number: string | null }>;
  /** "Switch email" in the live panel on a run that uses a test-data row: the row gets the new address */
  onEmailSwitched?: (recordId: string, from: string, to: string) => void;
  /** called after each real (non-dry) run that used a test-data row */
  onRecordDone?: (recordId: string, status: 'used' | 'failed' | 'new', error: string | undefined, batchId: string) => void;
}

export class BatchRunner {
  batch: Batch;
  private stopped = false;
  private cutShort = false; // Stop ended a run that was still going
  private browser?: Browser;
  private contexts = new Set<BrowserContext>();
  private lastSave = 0;
  /** the run that ended last was ended by you (Mark done / failed, Stop) - the batch then closes everything at once */
  private lastEndedByYou = false;
  private saveLater?: ReturnType<typeof setTimeout>;
  private pacing: Pacing;

  constructor(private opts: StartOptions, private emit: Emit) {
    const { flow, site, config, dryRun, records } = opts;
    if (records && !records.length) throw new Error('No test-data rows to run');
    if (opts.breeders && !opts.breeders.length) throw new Error('No breeders picked');
    if (opts.breeders && dryRun) throw new Error('Breeder runs are real runs - not dry runs');
    if (opts.breeders && records && records.length < opts.breeders.length) throw new Error('Fewer test-data rows than breeders');
    const total = dryRun ? 1 : opts.breeders ? opts.breeders.length : records ? records.length : Math.max(1, config.count);
    this.pacing = withPacingDefaults(config.pacing);
    this.batch = {
      id: newId(),
      configId: config.id,
      configName: config.name ?? (dryRun ? 'Dry run' : 'Run'),
      flowId: flow.id,
      flowName: flow.name,
      siteName: site.name,
      siteUrl: site.url,
      dryRun,
      network: opts.network ?? 'direct',
      browser: config.browserChannel,
      datasetId: opts.dataset?.id,
      datasetName: opts.dataset?.name,
      startedAt: new Date().toISOString(),
      status: 'running',
      total,
      breeders: opts.breeders?.length,
      runs: Array.from({ length: total }, (_, index) => ({ index, status: 'pending', log: [], ...(opts.breeders ? { breeder: opts.breeders[index] } : {}) })),
    };
  }

  private log(msg: string, run?: number) {
    this.emit('log', { batchId: this.batch.id, run, msg, t: new Date().toISOString() });
  }

  private save(force = false) {
    const now = Date.now();
    if (!force && now - this.lastSave < 700) {
      // throttled: save once more shortly, so the last change is never left unsaved / unshown
      this.saveLater ??= setTimeout(() => {
        this.saveLater = undefined;
        this.save(true);
      }, 700 - (now - this.lastSave));
      return;
    }
    if (this.saveLater) clearTimeout(this.saveLater);
    this.saveLater = undefined;
    this.lastSave = now;
    batches.save(this.batch);
    this.emit('batch', { id: this.batch.id, status: this.batch.status });
  }

  /** settles when Stop is pressed (so waits that aren't steps - the browser starting, a paused batch - end at once) */
  private stopWake!: () => void;
  private stopSignal = new Promise<void>((r) => (this.stopWake = r));
  /** runs that "Pause batch" put on hold (only these go on again with "Resume batch") */
  private pausedByBatch = new Set<number>();
  private unpause?: () => void;
  private pauseGate?: Promise<void>;

  async stop() {
    this.stopped = true;
    this.stopWake();
    this.unpause?.();
    this.log('Stop requested - closing browsers');
    for (const c of this.ctl.values()) {
      c.interrupt?.();
      c.wake?.();
    }
    // all at once, and never wait forever on a browser that doesn't answer
    await Promise.all([...this.contexts].map((c) => Promise.race([c.close().catch(() => {}), new Promise((r) => setTimeout(r, 8000))])));
  }

  // ---------- live control (pause / manual / step back & forward) ----------

  /**
   * Per run: commands from the live panel, and hooks into the step that is running right now.
   * `busyAt` = index of the step being executed (undefined between steps), so Back / Skip are taken
   * relative to the step you saw on screen when you pressed them. `finished` = "Mark done / failed" pressed.
   */
  private ctl = new Map<
    number,
    {
      queue: (RunCommand & { at?: number })[];
      wake?: () => void;
      interrupt?: () => void;
      busyAt?: number;
      finished?: 'success' | 'failed';
      restart?: 'same' | 'next'; // "Restart run" pressed: start over in a fresh browser (same / next proxy)
    }
  >();
  /** the proxy each run is connected through (so "Restart - same proxy" can use it again) */
  private runProxy = new Map<number, { proxy: PwProxy; label: string }>();
  /** how often each run was started over by the bot because the "Join" pop-up didn't open */
  private joinRestarts = new Map<number, number>();
  /** runs started over because the site didn't load (twice at most, each with the next proxy) */
  private loadRestarts = new Map<number, number>();
  private directExit?: Promise<ExitIp | undefined>;

  private ctlFor(index: number) {
    let c = this.ctl.get(index);
    if (!c) this.ctl.set(index, (c = { queue: [] }));
    return c;
  }

  /** Live snapshot of one run for the app's live panel (sent on every change). */
  private live(run: RunResult, note?: string) {
    this.emit('live', this.snapshot(run, note));
  }

  /** Current state of every run in progress (for a live panel that opens mid-run). */
  liveSnapshots() {
    return this.batch.runs.filter((r) => r.status === 'running').map((r) => this.snapshot(r));
  }

  private snapshot(run: RunResult, note?: string) {
    return {
      batchId: this.batch.id,
      dryRun: this.batch.dryRun,
      headless: !this.batch.dryRun && this.opts.config.headless,
      flowId: this.batch.flowId,
      flowName: this.batch.flowName,
      siteName: this.batch.siteName,
      browser: this.batch.browser,
      network: this.batch.network,
      total: this.batch.total,
      run: { ...run, log: run.log.slice(-12) },
      note,
    };
  }

  /** Commands from the live panel. Moving through the steps switches this run (only) to manual. */
  control(index: number, c: RunCommand) {
    const run = this.batch.runs[index];
    if (!run || run.status !== 'running') throw new Error('That run is not running any more');
    const ctl = this.ctlFor(index);
    if (c.cmd === 'restart') {
      if (c.proxy === 'next' && this.opts.network !== 'proxy') throw new Error('This run doesn’t use a proxy');
      ctl.restart = c.proxy === 'next' ? 'next' : 'same';
      this.log(`Run #${index + 1}: restart requested by you (${ctl.restart === 'next' ? 'next proxy' : 'same proxy'})`, index);
      ctl.interrupt?.(); // whatever the run is waiting on stops now
      ctl.wake?.(); // waiting for you in manual mode → go
      this.live(run);
      return;
    }
    if (c.cmd === 'resume') {
      ctl.queue = [];
      run.mode = 'auto';
      run.handover = undefined;
      this.log(`Run #${index + 1}: back to automatic`, index);
      // "Resume auto" on a run that "Pause batch" held: that resumes the batch too (both screens show the same)
      if (this.pausedByBatch.delete(index) && this.batch.paused && !this.pausedByBatch.size) {
        this.batch.paused = false;
        this.unpause?.();
        this.log('Batch resumed');
      }
      ctl.wake?.();
      this.save(true); // straight away (not throttled), so the Runs screen updates at once
      this.live(run);
      return;
    } else {
      if (run.mode !== 'manual') this.log(`Run #${index + 1}: switched to manual`, index);
      run.mode = 'manual';
      run.manual = true;
      if (c.cmd === 'finish') {
        ctl.finished = c.result === 'success' ? 'success' : 'failed';
        this.log(`Run #${index + 1}: marked ${ctl.finished === 'success' ? 'done' : 'failed'} by you`, index);
      }
      if (c.cmd !== 'pause') ctl.queue.push({ ...c, at: ctl.busyAt });
      // a step that is still waiting (for its element, the page…) stops now - the command takes effect straight away
      // instead of after that step; "Run step" lets the current step finish first
      if (c.cmd !== 'step') ctl.interrupt?.();
    }
    ctl.wake?.();
    this.save();
    this.live(run);
  }

  /**
   * "Switch email" (live panel): this run goes on with another Temp mail inbox - a chosen unused one, or a new one.
   * The old address is marked used (burnt) or set free again. The run pauses at the email step, so "Resume auto"
   * types the new address (and the code is read from the new inbox).
   */
  async switchEmail(index: number, o: { email?: string; fresh?: boolean; burnOld?: boolean }) {
    const run = this.batch.runs[index];
    if (!run || run.status !== 'running' || !run.identity) throw new Error('That run is not running any more');
    const old = run.identity.email;
    let next: string;
    const oldKind = findMailbox(old)?.kind ?? this.mailSource();
    if (o.fresh) {
      // "a new one": a new Temp mail inbox, or the next unused Outlook account when this run used Outlook
      if (oldKind === 'outlook' || !otpOverridden()) next = await claimMailbox('outlook');
      else {
        next = (await createOne({ domain: 'random' })).address;
        holdInbox(next);
      }
    } else if (o.email) {
      const box = findMailbox(o.email);
      if (!box) throw new Error(`${o.email} is not one of your Outlook accounts`);
      const a = box.acc;
      if (a.address.toLowerCase() === old.toLowerCase()) throw new Error('This run already uses that address');
      if (a.usedAt) throw new Error(`${a.address} was already used by a run - pick an unused one`);
      if (box.kind === 'outlook' && box.acc.status !== 'ready') throw new Error(`${a.address} is not signed in yet (Outlook tab)`);
      if (isClaimed(a.address)) throw new Error(`${a.address} is in use by another run right now`);
      holdInbox(a.address);
      next = a.address;
    } else next = await claimMailbox(oldKind);
    if (run.status !== 'running') {
      releaseInbox(next);
      throw new Error('That run is not running any more');
    }
    if (o.burnOld && markInboxUsed(old, `${this.batch.configName} #${index + 1} - switched away from it`)) this.log(`Run #${index + 1}: ${old} marked used (switched away)`, index);
    else releaseInbox(old);
    run.identity.email = next;
    if (!otpOverridden()) primeMailbox(next);
    if (run.recordId) {
      try {
        this.opts.onEmailSwitched?.(run.recordId, old, next);
      } catch {
        /* the run goes on with the new address anyway */
      }
    }
    // pause at the email step: "Resume auto" types the new address from there
    const steps = this.opts.flow.steps;
    const emailStep = steps.findIndex((s) => s.field === 'email' && s.action === 'fill');
    this.control(index, emailStep >= 0 ? { cmd: 'jump', to: emailStep } : { cmd: 'pause' });
    run.handover = emailStep >= 0
      ? `Email switched to ${next}. Press “Resume auto” to type it in from step ${emailStep + 1} - or type it in the browser yourself.`
      : `Email switched to ${next}. Type it in the browser yourself, then press “Resume auto”.`;
    run.log.push({ ms: 0, stepIndex: Math.max(0, emailStep), action: 'wait', field: 'email', status: 'rule', message: `email switched by you: ${old} → ${next}${o.burnOld ? ' (old one marked used)' : ''}` });
    this.log(`Run #${index + 1}: email switched ${old} → ${next}`, index);
    this.save(true);
    this.live(run);
    return { email: next };
  }

  /** where generated runs take their email: the setup's choice (Temp mail unless Outlook is picked) */
  private mailSource(): MailSource {
    // Outlook accounts only now; Temp mail stays for the self-test's mock site (it asks for it by name)
    return this.opts.config.data?.emailSource === 'tempmail' && otpOverridden() ? 'tempmail' : 'outlook';
  }

  /** "Pause batch": no new run starts, and every run going on its own now pauses at its current step. */
  pause() {
    if (this.stopped || this.batch.status !== 'running') throw new Error('This batch is not running any more');
    if (this.batch.paused) return;
    this.batch.paused = true;
    this.pauseGate = new Promise((r) => (this.unpause = r));
    for (const r of this.batch.runs) {
      if (r.status !== 'running' || r.mode === 'manual') continue; // already waiting for you: leave it as it is
      this.pausedByBatch.add(r.index);
      this.control(r.index, { cmd: 'pause' });
    }
    this.log('Batch paused - no new run starts until you resume');
    this.save(true);
  }

  /** "Resume batch": the runs it paused go on by themselves again, and new runs start again. */
  resume() {
    if (!this.batch.paused) return;
    this.batch.paused = false;
    for (const i of [...this.pausedByBatch]) {
      const r = this.batch.runs[i];
      if (r?.status === 'running' && r.mode === 'manual' && !r.handover) this.control(i, { cmd: 'resume' });
    }
    this.pausedByBatch.clear();
    this.unpause?.();
    this.log('Batch resumed');
    this.save(true);
  }

  /** Before each step: in auto mode go on; in manual mode wait for a command. */
  private async gate(
    run: RunResult,
    i: number,
    n: number,
    failed?: () => Rule | undefined,
  ): Promise<{ kind: 'run' } | { kind: 'move'; to: number; skipped?: boolean } | { kind: 'finish'; result: 'success' | 'failed' }> {
    const ctl = this.ctlFor(run.index);
    run.cursor = i;
    for (;;) {
      if (this.stopped) throw new Error('Stopped');
      if (ctl.restart) throw new RestartRun(ctl.restart);
      if (ctl.finished) return { kind: 'finish', result: ctl.finished };
      const f = failed?.();
      if (f) throw ruleFailure(f); // also while waiting for you in manual mode
      const c = ctl.queue.shift();
      if (c) {
        // pressed while a step was running: relative to that step (it may have finished meanwhile)
        const from = c.at ?? i;
        if (c.cmd === 'step') return { kind: 'run' };
        if (c.cmd === 'back') return { kind: 'move', to: Math.max(0, from - 1) };
        if (c.cmd === 'forward') {
          if (from + 1 <= i) return { kind: 'move', to: i }; // that step finished anyway - nothing left to skip
          return { kind: 'move', to: Math.min(n, from + 1), skipped: true };
        }
        if (c.cmd === 'jump') return { kind: 'move', to: Math.max(0, Math.min(n, Math.floor(Number(c.to) || 0))) };
        if (c.cmd === 'finish') return { kind: 'finish', result: c.result === 'success' ? 'success' : 'failed' };
        continue;
      }
      if (run.mode !== 'manual') return { kind: 'run' };
      run.waiting = true;
      this.live(run);
      await new Promise<void>((r) => (ctl.wake = r));
      ctl.wake = undefined;
      run.waiting = false;
    }
  }

  /**
   * If a human check (Press & Hold, CAPTCHA) is on screen, switch this run to manual and bring the
   * live panel up so you can deal with it in the browser. Background (headless) runs have no window
   * to do that in, so they fail with a clear message instead.
   */
  private async handOverIfHumanCheck(run: RunResult, page: Page, i: number, seen?: string) {
    const kind = (await detectHumanCheck(page)) ?? seen;
    if (!kind) return false;
    if (this.isHeadless()) {
      run.failedStep = i;
      throw new Error(`${kind} appeared - it needs a person, and this run's browser is hidden. Turn off "Run in the background" to handle it yourself.`);
    }
    this.handOver(run, i, `${kind} on screen - complete it in the browser, then press “Resume auto”.`, `${kind} on screen - handed over to you`);
    return true;
  }

  private isHeadless() {
    return !this.batch.dryRun && this.opts.config.headless;
  }

  /** Pause this run at step i (manual mode) and bring the live panel up. */
  /** the account is made already: the "run succeeded" toast was seen, or the header shows the profile icon
   *  (twice, 0.7 s apart) - how it showed, else '' */
  private async signedInNow(page: Page, rules: Rule[], fired: Set<string>, flashed: Map<string, number>): Promise<string> {
    const goal = rules.find((r) => r.enabled && isEndRule(r) && r.action === 'success');
    if (!goal) return '';
    if (flashed.has(goal.id) && (!goal.onlyAfter || fired.has(goal.onlyAfter))) return `"${goal.name}" seen`;
    if (!(await signedInHeader(page).catch(() => false))) return '';
    await page.waitForTimeout(700).catch(() => {});
    return (await signedInHeader(page).catch(() => false)) ? 'signed in (profile icon in the header)' : '';
  }

  private handOver(run: RunResult, i: number, banner: string, logMsg: string) {
    run.mode = 'manual';
    run.manual = true;
    run.cursor = i;
    run.handover = banner;
    run.log.push({ ms: 0, stepIndex: i, action: 'wait', field: 'none', status: 'rule', message: logMsg });
    this.log(`Run #${run.index + 1}: step ${i + 1} - ${logMsg}. ${banner}`, run.index);
    this.save(true);
    this.live(run);
    this.emit('ui', { showLive: true, attention: true });
  }

  /**
   * While a step waits for its element: a "Select a province" pop-up that some sites show (only sometimes) after
   * "Join Now" is answered with Ontario, so the step's element (the email box…) can show up.
   */
  private watchForProvinceGate(run: RunResult, page: Page, i: number, step: Step) {
    let on = true;
    void (async () => {
      while (on && !this.stopped) {
        await new Promise((r) => setTimeout(r, 800));
        if (!on || run.mode === 'manual') break;
        const picked = await handleProvinceGate(page).catch(() => null);
        // (logged even when the step already went on meanwhile - the pick is what let it go on)
        if (picked) {
          run.log.push({ ms: 0, stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `"Select a province" pop-up → picked ${picked}` });
          this.log(`Run #${run.index + 1}: step ${i + 1} - "Select a province" pop-up, picked ${picked}`, run.index);
          this.live(run);
        }
      }
    })();
    return { stop: () => void (on = false) };
  }

  /** Poll for a human check about once a second; when one shows up, abort the waiting step. */
  private watchForHumanCheck(page: Page, signal: StepSignal) {
    let on = true;
    void (async () => {
      while (on && !signal.aborted && !this.stopped) {
        await new Promise((r) => setTimeout(r, 900));
        if (!on) break;
        const kind = await detectHumanCheck(page);
        if (kind && on) Object.assign(signal, { aborted: true, reason: `${kind} appeared`, kind });
      }
    })();
    return { stop: () => void (on = false) };
  }

  /**
   * Some failures only flash by - e.g. a "We found an account with that email." toast that shows for a
   * second before the site jumps to its log-in page. Look for every "fail the run" rule a few times a
   * second for the whole run, so the step checks don't have to be looking at that exact moment.
   */
  private watchForFailText(page: Page, rules: Rule[], fired: Set<string>, onHit: (r: Rule) => void, flashed?: Map<string, number>) {
    let on = true;
    void (async () => {
      while (on && !this.stopped) {
        await new Promise((r) => setTimeout(r, 300));
        if (!on) break;
        const active = rules.filter((r) => r.enabled && r.action === 'fail' && (!r.onlyAfter || fired.has(r.onlyAfter)));
        if (!active.length) continue;
        // a toast already gone again was still caught by the page itself (installFlashCatcher)
        const hit = active.find((r) => flashed?.has(r.id)) ?? (await matchRuleNow(page, active).catch(() => null));
        if (hit && on) {
          onHit(hit);
          break;
        }
      }
    })();
    return { stop: () => void (on = false) };
  }

  /**
   * "pause" rules (e.g. "Unfortunately there was a problem with your registration"): a toast that shows - even for a
   * moment - stops the run where it is, like "Take over". After you resume it pauses again only for a new showing.
   */
  private watchForPauseText(run: RunResult, page: Page, rules: Rule[], fired: Set<string>, flashed: Map<string, number>) {
    const pauseRules = rules.filter((r) => r.enabled && r.action === 'pause');
    let on = pauseRules.length > 0;
    let quietUntil = 0;
    const forget = () => pauseRules.forEach((r) => flashed.delete(r.id));
    void (async () => {
      while (on && !this.stopped) {
        await new Promise((r) => setTimeout(r, 300));
        if (!on || run.status !== 'running') break;
        if (run.mode === 'manual') {
          quietUntil = Date.now() + 6000; // the same toast may still be up when you resume
          forget();
          continue;
        }
        if (Date.now() < quietUntil) {
          forget();
          continue;
        }
        const active = pauseRules.filter((r) => !r.onlyAfter || fired.has(r.onlyAfter));
        const hit = active.find((r) => flashed.has(r.id)) ?? (await matchRuleNow(page, active).catch(() => null));
        if (!hit || !on || (run.mode as RunResult['mode']) === 'manual' || run.status !== 'running') continue;
        forget();
        fired.add(hit.id);
        const what = hit.name.split('→')[0].trim();
        try {
          this.control(run.index, { cmd: 'pause' });
        } catch {
          break;
        }
        run.handover = `"${what}" showed up on the page - sort it out in the browser (or switch the email below), then press “Resume auto”.`;
        run.log.push({ ms: 0, stepIndex: run.cursor ?? 0, action: 'wait', field: 'none', status: 'rule', message: `"${what}" → paused for you` });
        this.log(`Run #${run.index + 1}: "${hit.name}" seen - paused for you`, run.index);
        this.save(true);
        this.live(run);
        this.emit('ui', { showLive: true, attention: true });
      }
    })();
    return { stop: () => void (on = false) };
  }

  /** Show which public IP the run browses from (proxy runs: through the proxy). Never blocks the run. */
  /** Read the browser details from inside the page, the way a website would (for the live panel). */
  private trackSeen(run: RunResult, page: Page) {
    // plain-text script: build tools can't rewrite it (see collectPageDiag)
    const js = `(() => ({
      memory: navigator.deviceMemory,
      webdriver: navigator.webdriver,
      gpu: (() => { try { const g = document.createElement('canvas').getContext('webgl'); const e = g && g.getExtension('WEBGL_debug_renderer_info'); return e ? String(g.getParameter(e.UNMASKED_RENDERER_WEBGL)) : ''; } catch (e) { return ''; } })(),
      canvas: (() => { try { const c = document.createElement('canvas'); c.width = 220; c.height = 40; const x = c.getContext('2d'); x.textBaseline = 'top'; x.font = '16px Arial'; x.fillStyle = '#f60'; x.fillRect(110, 2, 60, 20); x.fillStyle = '#069'; x.fillText('Lancaster fingerprint 1', 2, 14); const s = c.toDataURL(); let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return (h >>> 0).toString(16).padStart(8, '0'); } catch (e) { return ''; } })(),
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      language: navigator.language,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      screen: screen.width + 'x' + screen.height,
      viewport: innerWidth + 'x' + innerHeight,
      dpr: Math.round(devicePixelRatio * 100) / 100,
      cores: navigator.hardwareConcurrency,
      colorScheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    }))()`;
    const read = () =>
      void Promise.race([page.evaluate<SeenFingerprint>(js), new Promise<undefined>((r) => setTimeout(() => r(undefined), 5000))])
        .then((seen) => {
          if (!seen || page.isClosed()) return;
          run.seen = seen;
          this.live(run);
        })
        .catch(() => {});
    // once the first real page has loaded: that's where the run's fingerprint script is in place
    page.once('load', read);
  }

  private trackExitIp(run: RunResult, page: Page) {
    if (run.proxy?.ip) {
      run.exit = { ip: run.proxy.ip, country: run.proxy.country, city: run.proxy.city };
      return this.live(run);
    }
    const get = this.opts.network === 'proxy'
      ? lookupExit(async (u) => (await page.context().request.get(u, { timeout: 10000 })).json())
      : (this.directExit ??= lookupExit(async (u) => (await fetch(u, { signal: AbortSignal.timeout(8000) })).json()).catch(() => undefined));
    void Promise.resolve(get)
      .then((x) => {
        if (!x || run.status !== 'running') return;
        run.exit = { ip: x.ip, country: x.country, city: x.city, region: x.region };
        this.live(run);
      })
      .catch(() => {});
  }

  async start() {
    const { config, dryRun } = this.opts;
    this.save(true);
    try {
      // No Playwright "slowMo": with it, pressing Stop while a page loads makes Playwright throw
      // "Object with guid response@… was not bound in the connection" and every later run hangs.
      // The slow-motion setting is applied by us instead, as a pause between steps (see the step loop).
      // A browser that never finishes starting (e.g. Camoufox opening and closing again) must not keep the
      // batch "Running" forever: give up after a while, and Stop ends the wait at once.
      const launching = launchBrowser(config.browserChannel, { headless: dryRun ? false : config.headless });
      const got = await Promise.race([
        launching,
        this.stopSignal.then(() => 'stopped' as const),
        new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), LAUNCH_TIMEOUT_MS)),
      ]);
      if (got === 'stopped' || got === 'timeout') {
        void launching.then((b) => b.close()).catch(() => {}); // if it does start after all, close it
        if (got === 'stopped') {
          for (const r of this.batch.runs) Object.assign(r, { status: 'stopped', error: 'Stopped before the browser had started' });
          this.batch.status = 'stopped';
          this.batch.finishedAt = new Date().toISOString();
          this.save(true);
          this.log('Stopped while the browser was starting');
          return;
        }
        throw new Error(`the browser didn't start within ${LAUNCH_TIMEOUT_MS / 1000} s`);
      }
      this.browser = got;
    } catch (e) {
      this.batch.status = 'done';
      this.batch.finishedAt = new Date().toISOString();
      for (const r of this.batch.runs) Object.assign(r, { status: 'failed', error: `Browser launch failed: ${(e as Error).message}` });
      this.save(true);
      this.log(`Browser launch failed: ${(e as Error).message}`);
      return;
    }

    const used = usedFingerprints.load();
    let next = 0;
    const worker = async () => {
      while (!this.stopped && next < this.batch.total) {
        // paused batch: no new run starts until "Resume" (or Stop)
        while (this.batch.paused && !this.stopped) await Promise.race([this.pauseGate, this.stopSignal]);
        if (this.stopped) break;
        const i = next++;
        await this.runOne(this.batch.runs[i], used);
        if (!dryRun) usedFingerprints.save(used);
      }
    };
    const n = dryRun ? 1 : Math.max(1, Math.min(config.concurrency, this.batch.total));
    this.log(`Starting ${this.batch.total} run(s), ${n} at a time${dryRun ? ' - DRY RUN (submit steps are skipped)' : ''} - ${this.opts.network === 'proxy' ? 'via PROXY (new proxy every run)' : 'direct connection'} - browser: ${config.browserChannel}`);
    if (this.opts.network === 'proxy' && n > 1 && this.opts.proxy?.rotateUrl.trim())
      this.log('Warning: a "change IP" link is set and several runs go at the same time - rotating mid-run can break the other runs. Use 1 run at a time with a rotate link.');
    await Promise.all(Array.from({ length: n }, worker));

    for (const r of this.batch.runs) if (r.status === 'pending') r.status = 'stopped';
    this.batch.paused = false;
    // "stopped" only if Stop actually cut a run short (not when it just closed a finished dry run's window)
    this.batch.status = this.cutShort || this.batch.runs.some((r) => r.status === 'stopped') ? 'stopped' : 'done';
    this.batch.finishedAt = new Date().toISOString();
    // close the browser (Camoufox…) - but never let a browser that doesn't answer keep the batch "Running"
    await Promise.race([this.browser.close().catch(() => {}), new Promise((r) => setTimeout(r, 10_000))]);
    this.save(true);
    this.log(`Finished: ${JSON.stringify(this.counts())}`);
    // the batch ended because of you (last run marked done / failed, or Stop): the live window closes now,
    // instead of staying up a few seconds to show the result
    if (this.stopped || this.lastEndedByYou) this.emit('ui', { hideLive: true, batchId: this.batch.id });
  }

  /** a new random fingerprint for one run (direct connection: this PC's clock, as the site sees this PC's IP) */
  private newFingerprint(used: Set<string>) {
    const { config, dryRun } = this.opts;
    return nextFingerprint(used, {
      headed: dryRun || !config.headless,
      engine: this.browser?.browserType().name() === 'firefox' ? 'firefox' : 'chromium',
      // proxy: the expected exit country to start with (made exact once the exit IP is known); direct: this PC's clock
      timezoneId: this.opts.network === 'proxy' ? undefined : localTimeZone(),
      country: this.opts.network === 'proxy' ? this.opts.proxy?.expectCountry.trim() || undefined : undefined,
    });
  }

  private counts() {
    const c: Record<string, number> = {};
    for (const r of this.batch.runs) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }

  /** `again`: "Restart run" from the live panel - same person (row / identity), fresh browser, same or next proxy. */
  private async runOne(run: RunResult, used: Set<string>, again?: 'same' | 'next', why = 'restarted by you'): Promise<void> {
    const { flow, site, config, rules, dryRun } = this.opts;
    const data: DataSettings = config.data;
    run.status = 'running';
    run.startedAt = new Date().toISOString();
    const record = this.opts.records?.[run.index];
    let needInbox = false; // the run takes an unused Temp mail inbox at its start (below)
    if (!again || !run.identity) {
      run.identity = record ? recordToIdentity(record, data, run.index) : generateIdentity(data, run.index);
      run.recordId = record?.id;
      needInbox = !record;
      if (record) holdInbox(record.email);
      run.fingerprint = this.newFingerprint(used);
    } else {
      // start over: nothing of the attempt before counts against this one - a new fingerprint too
      run.fingerprint = this.newFingerprint(used);
      Object.assign(run, { error: undefined, failedStep: undefined, handover: undefined, waiting: false, diag: undefined, note: undefined, exit: undefined, seen: undefined });
      run.log.push({ ms: 0, stepIndex: 0, action: 'goto', field: 'none', status: 'rule', message: `${why} - fresh browser, ${again === 'next' ? 'next proxy' : 'same proxy'}` });
    }
    this.save();
    this.log(`Run #${run.index + 1}: ${again ? 'restarting - ' : ''}${run.identity.email} | ${run.identity.firstName} ${run.identity.lastName} | ${run.fingerprint!.key}`, run.index);

    const fp = run.fingerprint!;
    // texts of "fail" / "success" rules seen on any page of this run, even for a moment (rule id → when)
    const flashed = new Map<string, number>();
    const flashRules = rules.filter((r) => r.enabled && (r.action === 'fail' || r.action === 'success' || r.action === 'pause'));
    let burntBy: Rule | undefined; // failed by a rule that uses up the inbox anyway ("account put on hold")
    const proxyCfg = this.opts.network === 'proxy' ? this.opts.proxy : undefined;
    let context: BrowserContext | undefined;
    let openedPage: Page | undefined;
    let blocked = 0;
    // proxy data: photos / video / fonts skipped with "Save data", and always once the account is made
    const trim = { heavy: !!proxyCfg?.saveData, signedIn: false };
    const openContext = async (proxy?: PwProxy): Promise<Page> => {
      if (context) {
        await context.close().catch(() => {});
        this.contexts.delete(context);
      }
      const headlessChrome = this.browser!.browserType().name() === 'chromium' && this.isHeadless();
      const creating = this.browser!.newContext({
        viewport: fp.viewport,
        deviceScaleFactor: fp.deviceScaleFactor,
        locale: fp.locale,
        timezoneId: fp.timezoneId,
        colorScheme: fp.colorScheme,
        // headless Chromium says "HeadlessChrome/…" in its user agent: say "Chrome/…" like a normal window
        userAgent: headlessChrome ? `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${this.browser!.version().split('.')[0]}.0.0.0 Safari/537.36` : undefined,
        proxy,
      });
      // a browser that died can leave this waiting for ever - Stop must still end the run
      const c = await Promise.race([creating, this.stopSignal.then((): never => { throw new Error('Stopped'); })]);
      this.contexts.add(c);
      context = c;
      // this run's fingerprint, applied inside every page before the site's own scripts
      await c.addInitScript(stealthScript(fp, { headlessChrome })).catch(() => {});
      await installFlashCatcher(c, flashRules, (id) => {
        if (flashed.has(id)) return;
        flashed.set(id, Date.now());
        const r = flashRules.find((x) => x.id === id);
        if (r) this.log(`Run #${run.index + 1}: "${r.name}" seen on the page`, run.index);
      }).catch(() => {});
      if (this.stopped) throw new Error('Stopped'); // Stop came in while the context was being created
      if (proxy) await trimTraffic(c, trim, () => blocked++);
      // Playwright quirk: if the context is closed (Stop) while newPage() is opening the tab,
      // newPage() never settles - the run would hang forever. Treat the close as "stopped".
      const closed = new Promise<never>((_, reject) => c.once('close', () => reject(new Error('Stopped'))));
      closed.catch(() => {});
      const p = await Promise.race([c.newPage(), closed]);
      p.setDefaultTimeout(config.stepTimeoutMs);
      await clearSiteData(c, p, site.url);
      openedPage = p;
      return p;
    };

    const retries = new Map<string, number>();
    const fired = new Set<string>(); // rules that fired this run
    // steps after a click whose element didn't show up in time: 1 = waited longer, 2 = also clicked the button again
    const patience = new Map<number, number>();
    const longWait = this.opts.longWaitMs ?? Math.max(config.stepTimeoutMs * 2, 45000);
    // after a "Service unavailable" / log-in recovery the run pauses for you when stuck instead of failing
    const recovering = () => rules.some((r) => fired.has(r.id) && (r.action === 'retry' || r.action === 'login'));
    const steps = flow.steps;
    let i = 0;
    let reachedEnd = true;
    let signedInEarly = ''; // the account was made before the flow's last step ("Welcome back" / profile icon): how it showed
    let manualResult: 'success' | 'failed' | undefined;
    let restartAs: 'same' | 'next' | undefined; // "Restart run" pressed: start over after this attempt is closed
    let restartWhy = 'restarted by you';
    let failSeen: Rule | undefined; // a "fail the run" text seen by the background watcher (e.g. a short toast)
    let failWatch: { stop: () => void } | undefined;
    let pauseWatch: { stop: () => void } | undefined;
    let headerWatch: ReturnType<typeof setInterval> | undefined; // result page: the signed-in header
    // "Wrong code": the codes the site turned down, and how often a newer one was entered
    const triedCodes = new Set<string>();
    let codeRetries = 0;
    const otpIdx = steps.findIndex((s) => s.field === 'otp');
    const emailIdx = steps.findIndex((s) => s.field === 'email' && s.action === 'fill');
    let emailSwaps = 0; // "Too many failed log in attempts": emails swapped for another one in this run
    let signupSkipped = false; // breeder run: the profile had no "Call" button, so no account was made or taken
    let stepSignal: StepSignal | undefined; // the step that is running now (the watcher can cut its wait short)
    run.mode = 'auto';
    run.cursor = 0;
    const isManual = () => run.mode === 'manual'; // (changed from the live panel at any time)
    // a command from the live panel (Take over, Back, Skip, Mark failed, Stop) cuts whatever the run is waiting on
    // short - the step's element, a slow page, a pause - so it takes effect at once instead of after that wait
    const runCtl = this.ctlFor(run.index);
    let cutNow = () => {};
    let cutP = new Promise<void>((r) => (cutNow = r));
    let cutSeen = false; // set when a cut ended the current step
    runCtl.interrupt = () => {
      if (stepSignal) Object.assign(stepSignal, { aborted: true, reason: 'Interrupted by you', kind: 'user' });
      cutSeen = true;
      cutNow();
      cutP = new Promise<void>((r) => (cutNow = r)); // later waits aren't cut by this one
    };
    /** `p`, or nothing as soon as you press a button in the live panel */
    const orCut = <T>(p: Promise<T>): Promise<T | void> => {
      p.catch(() => {}); // when cut, a later failure of the abandoned wait is nobody's business
      return Promise.race([p, cutP]);
    };
    let byYou = false; // ended with "Mark done / failed"
    const finishedByYou = () => {
      byYou = true;
      const result = runCtl.finished ?? manualResult!;
      run.status = dryRun ? (result === 'success' ? 'dry-run-ok' : 'failed') : result;
      if (result === 'failed') run.error = 'Marked as failed by you';
      this.log(`Run #${run.index + 1}: finished by you - ${result}`, run.index);
    };

    const push = (l: Omit<StepLog, 'ms'> & { ms?: number }) => {
      run.log.push({ ms: 0, ...l });
      this.save();
      this.live(run);
    };

    // breeder runs look at the profile first (below) and take an account only when it has a "Call" button
    const precheck = !!run.breeder && !dryRun && !again;
    const takeInbox = async () => {
      if (needInbox) {
        needInbox = false;
        const source = this.mailSource();
        this.live(run, `Taking an unused ${sourceLabel(source)} for this run…`);
        run.identity!.email = await claimMailbox(source);
        this.log(`Run #${run.index + 1}: email ${run.identity!.email} (${sourceLabel(source)})`, run.index);
        this.save();
      }
      if (!otpOverridden()) primeMailbox(run.identity!.email); // Outlook: note the mail already there, before the code is asked for
    };

    /** Open a breeder's profile; a timeout reloads the page (up to 3 tries) instead of failing straight away.
     *  The later tries wait only for the page itself, not for every last file the page asks for. */
    const openProfile = async (pg: Page, b: { name: string; url: string }, stepIndex: number) => {
      const timeout = Math.max(config.stepTimeoutMs, 45_000);
      for (let attempt = 1; ; attempt++) {
        try {
          if (attempt === 1) await pg.goto(b.url, { waitUntil: 'load', timeout });
          else if (pg.url().split('#')[0] === b.url.split('#')[0]) await pg.reload({ waitUntil: 'domcontentloaded', timeout });
          else await pg.goto(b.url, { waitUntil: 'domcontentloaded', timeout });
          return;
        } catch (e) {
          if (this.stopped) throw new Error('Stopped');
          const msg = (e as Error).message.split('\n')[0];
          if (attempt >= 3) throw e;
          push({ stepIndex, action: 'goto', field: 'none', status: 'rule', message: `${b.name}'s profile didn't load (${msg}) - reloading (try ${attempt + 1} of 3)` });
          this.log(`Run #${run.index + 1}: ${b.name}'s profile didn't load - reloading (try ${attempt + 1} of 3)`, run.index);
          this.live(run, `Reloading ${b.name}'s profile (try ${attempt + 1} of 3)…`);
          await pg.waitForTimeout(1500).catch(() => {});
        }
      }
    };

    try {
      if (!precheck) await takeInbox();
      const sameProxy = again === 'same' ? this.runProxy.get(run.index) : undefined;
      let page: Page;
      if (proxyCfg && sameProxy) {
        run.proxy = { ...run.proxy, label: sameProxy.label };
        page = await openContext(sameProxy.proxy);
        this.log(`Run #${run.index + 1}: same proxy again - ${sameProxy.label}`, run.index);
      } else page = proxyCfg ? await this.connectViaProxy(run, proxyCfg, openContext) : await openContext();
      this.trackExitIp(run, page);
      this.trackSeen(run, page);

      // breeder runs: look at the breeder's profile first - no "Call" button means no phone to get, so no
      // sign-up and no Outlook account used: the run is done and the next breeder is next
      const pre = run.breeder;
      if (pre && precheck) {
        this.live(run, `Checking ${pre.name}'s profile for a "Call" button…`);
        this.log(`Run #${run.index + 1}: checking ${pre.name}'s profile before signing up - ${pre.url}`, run.index);
        const wasHeavy = trim.heavy;
        if (run.proxy) trim.heavy = true; // only the button matters here: no photos / video through the proxy
        const t0 = Date.now();
        try {
          await openProfile(page, pre, 0);
        } catch (e) {
          // nothing signed up and no email taken - "Retry" on the run tries this breeder again
          if (this.stopped) throw new Error('Stopped');
          throw new Error(`Couldn't open ${pre.name}'s profile (${pre.url}) before signing up: ${(e as Error).message.split('\n')[0]}`);
        }
        if (this.stopped) throw new Error('Stopped');
        {
          const call = await findCallButton(page, 10_000, () => this.stopped);
          if (this.stopped) throw new Error('Stopped');
          if (!call) {
            run.breederVisitedAt = new Date().toISOString();
            run.breederPhone = { phone: null, phones: [] };
            run.note = 'No phone available - the profile has no "Call" button (checked before signing up, no email used)';
            signupSkipped = true;
            run.identity = undefined; // no account was taken (the made-up email would only confuse)
            push({ stepIndex: 0, action: 'goto', field: 'none', status: 'rule', message: `no "Call" button on ${pre.name}'s profile - no phone available, sign-up skipped`, ms: Date.now() - t0 });
            this.log(`Run #${run.index + 1}: ${pre.name} - no "Call" button, no phone available - skipped without signing up`, run.index);
            run.status = 'success';
            return;
          }
          push({ stepIndex: 0, action: 'goto', field: 'none', status: 'ok', message: `${pre.name}'s profile has a "Call" button - signing up`, ms: Date.now() - t0 });
          this.log(`Run #${run.index + 1}: ${pre.name} has a "Call" button - signing up`, run.index);
        }
        trim.heavy = wasHeavy;
      }

      if (precheck) await takeInbox();
      const pace = this.pacing;
      const ctx = {
        page,
        identity: run.identity,
        siteUrl: site.url,
        timeoutMs: config.stepTimeoutMs,
        dryRun,
        typing: pace.enabled ? { min: pace.typeMinMs, max: pace.typeMaxMs } : undefined,
        // the code mailed after the email step: only mail from this attempt counts
        otp: async (signal?: StepSignal) => {
          const otpStep = steps.find((s) => s.field === 'otp');
          const base = {
            since: Date.parse(run.startedAt!),
            digits: Number(otpStep?.format) || undefined,
            signal,
            say: (msg: string) => this.live(run, msg),
            tried: triedCodes,
          };
          if (!triedCodes.size) return waitForOtp(run.identity!.email, { ...base, timeoutMs: Math.max(120_000, config.stepTimeoutMs) });
          // after a "Wrong code": a newer code may be on its way; none within 45 s → press "Resend code" and wait again
          try {
            return await waitForOtp(run.identity!.email, { ...base, timeoutMs: 45_000 });
          } catch (e) {
            if (signal?.aborted || this.stopped) throw e;
          }
          if (await resendCode(page, signal, (m) => this.live(run, m))) {
            push({ stepIndex: otpIdx, action: 'click', field: 'none', status: 'rule', message: 'no newer code arrived - pressed "Resend code"' });
          }
          return waitForOtp(run.identity!.email, { ...base, timeoutMs: 120_000 });
        },
      };
      const stopAt = dryRun ? finalSubmitIndex(steps) : -1;
      let acted = false;
      let readyUrl = '';
      failWatch = this.watchForFailText(page, rules, fired, (r) => {
        failSeen = r;
        fired.add(r.id);
        this.log(`Run #${run.index + 1}: "${r.name}" seen on the page`, run.index);
        if (stepSignal) Object.assign(stepSignal, { aborted: true, reason: `Rule "${r.name}" triggered` });
        this.ctlFor(run.index).wake?.(); // waiting for you in manual mode → end the run
      }, flashed);
      const failNow = () => failSeen;
      pauseWatch = this.watchForPauseText(run, page, rules, fired, flashed);

      for (;;) {
        if (this.stopped) throw new Error('Stopped');
        if (failSeen) {
          run.failedStep = Math.min(i, steps.length - 1);
          throw ruleFailure(failSeen);
        }
        // manual: the end of the flow waits for you to finish (or resume) instead of closing the run
        if (i >= steps.length && !isManual() && !runCtl.finished) break;
        cutSeen = false; // whatever was pressed is handled by the gate now
        const g = await this.gate(run, i, steps.length, failNow);
        if (g.kind === 'move') {
          if (g.skipped && i < steps.length)
            push({ stepIndex: i, action: steps[i].action, field: steps[i].field, status: 'skipped', message: 'skipped by you (manual)' });
          i = g.to;
          continue;
        }
        if (g.kind === 'finish') {
          manualResult = g.result;
          break;
        }
        if (i >= steps.length) break;
        // after the code was entered: "Welcome back" or the profile icon in the header means the account is made -
        // the rest of the flow isn't needed, straight on to the result (and the breeder's profile)
        if (!dryRun && !isManual() && otpIdx >= 0 && i > otpIdx) {
          let early = await this.signedInNow(page, rules, fired, flashed);
          // the site may sign you in while still asking for things (pet choice, names...): while the next step's
          // field is on the page, the flow goes on
          if (early && steps[i].selector && (await resolve(page, steps[i].selector!, 400).then(() => true, () => false))) early = '';
          if (early) {
            signedInEarly = early;
            push({ stepIndex: i - 1, action: steps[i - 1].action, field: steps[i - 1].field, status: 'rule', message: `${early} → account made, skipping steps ${i + 1}–${steps.length}` });
            this.log(`Run #${run.index + 1}: ${early} after step ${i} - skipping the rest of the flow`, run.index);
            for (let j = i; j < steps.length; j++) push({ stepIndex: j, action: steps[j].action, field: steps[j].field, status: 'skipped', message: 'not needed - already signed in' });
            i = steps.length;
            break;
          }
        }
        const step = steps[i];
        const manualStep = isManual();

        if (step.when && conditionValue(step.when.field, run.identity) !== step.when.equals) {
          push({ stepIndex: i, action: step.action, field: step.field, status: 'skipped', message: `condition ${step.when.field} = ${step.when.equals} not met` });
          i++;
          continue;
        }
        if (!manualStep && isStrayOptionClick(steps, i)) {
          push({ stepIndex: i, action: step.action, field: step.field, status: 'skipped', message: `recorded click on the option "${step.selector?.text ?? ''}" - the dropdown step next to it searches and picks this run's value` });
          i++;
          continue;
        }
        if ((step.field === 'middleName' || step.field === 'address2') && step.optional && !valueBlankSafe(step.field, run)) {
          push({ stepIndex: i, action: step.action, field: step.field, status: 'skipped', message: 'optional field left blank' });
          i++;
          continue;
        }

        // past the code step ("What are you looking for", the names, "Create my account") the bot doesn't linger:
        // short gaps and pauses there (the email → code screen keeps its full timing)
        const brisk = !manualStep && otpIdx >= 0 && i > otpIdx;
        // never act on a half-loaded page: after any navigation wait for the full load first
        if (step.action !== 'goto' && page.url() !== readyUrl) {
          this.live(run, 'Waiting for the page to finish loading…');
          await orCut(waitForPageReady(page, config.stepTimeoutMs, brisk ? 1000 : 4000));
        }
        // a "prove you're human" check → hand this run to you (the bot never touches it)
        if (!manualStep && (await this.handOverIfHumanCheck(run, page, i))) continue;
        // a person reads the page / moves to the next field before acting (not when you press "Run step")
        if (pace.enabled && acted && !manualStep) await orCut(page.waitForTimeout(brisk ? between(150, 400) : between(pace.stepMinMs, pace.stepMaxMs)));
        // "slow motion" setting: an extra fixed pause between steps (dry runs without pacing: at least 150 ms)
        const slow = dryRun && !pace.enabled ? Math.max(config.slowMoMs || 0, 150) : config.slowMoMs || 0;
        if (slow > 0 && acted && !manualStep) await orCut(page.waitForTimeout(slow));
        if (cutSeen) continue; // Take over / Back / Skip… pressed before this step started → it doesn't run
        acted = true;
        run.stepStartedAt = new Date().toISOString();
        this.live(run);

        if (dryRun && i === stopAt) {
          push({ stepIndex: i, action: step.action, field: step.field, status: 'would-submit', message: `would click "${describeSelector(step.selector)}"` });
          for (let j = i + 1; j < steps.length; j++) push({ stepIndex: j, action: steps[j].action, field: steps[j].field, status: 'not-reached' });
          const left = steps.length - 1 - i;
          if (left > 0) {
            run.note = `Dry run stopped before step ${i + 1} (the Submit step) - ${left} step${left > 1 ? 's' : ''} after it (${i + 2}–${steps.length}) were not tested. Use Real submit, or move the Submit flag to a later step, to test them.`;
            this.log(`Run #${run.index + 1}: ${run.note}`, run.index);
          }
          reachedEnd = false;
          break;
        }

        const ruleStep = step.isSubmit || step.checkRules;
        let interrupted: string | undefined; // a human check stopped this step while it was waiting
        try {
        const net = ruleStep ? watchNetwork(page) : null;
        const t0 = Date.now();
        // while the step waits for its element, keep an eye out for a human check popping up;
        // if one does, the step stops waiting (it never clicks into the check) and the run is handed over
        const signal: StepSignal = { aborted: false };
        const watch = manualStep ? null : this.watchForHumanCheck(page, signal);
        // the province pop-up only matters for steps that look for something on the page (not on a "click Ontario" step)
        const gateWatch = manualStep || step.action === 'goto' || PROVINCE_GATE_CHOICE.test(step.selector?.text?.trim() ?? '') ? null : this.watchForProvinceGate(run, page, i, step);
        stepSignal = signal;
        runCtl.busyAt = i;
        try {
          // a step that's already waited once for a slow page gets the longer wait
          const exec = executeStep({ ...ctx, signal, timeoutMs: patience.has(i) ? longWait : ctx.timeoutMs }, step);
          exec.catch(() => {});
          const cut = cutP.then(() => {
            throw new Error('Interrupted by you');
          });
          cut.catch(() => {});
          const value = await Promise.race([exec, cut]);
          push({ stepIndex: i, action: step.action, field: step.field, status: 'ok', value, ms: Date.now() - t0 });
        } catch (e) {
          await net?.settle(0);
          if (failSeen) {
            run.failedStep = i;
            throw ruleFailure(failSeen);
          }
          // a button in the live panel stopped this step: back to the gate, which carries out the command
          if (cutSeen) {
            push({ stepIndex: i, action: step.action, field: step.field, status: 'skipped', message: this.stopped ? 'stopped by you' : 'interrupted by you (live panel)', ms: Date.now() - t0 });
            continue;
          }
          if (signal.aborted) {
            interrupted = (signal as StepSignal & { kind?: string }).kind ?? 'Human check';
            throw e; // → hand over below, even for optional steps
          }
          // the step right after a click can't find its element (e.g. the email box after "Join Now"):
          //   1st time: the page is probably still loading - wait longer for it (no new click, that could close it again)
          //   2nd time: the click may not have registered - click that button again (by its text), wait once more
          //   only then the step fails
          const prev = steps[i - 1];
          const stage = patience.get(i) ?? 0;
          if (!manualStep && stage < 2 && /^Element not (found|filled)/.test((e as Error).message) && prev?.action === 'click' && !CHOICE_FIELDS.includes(prev.field)) {
            patience.set(i, stage + 1);
            const label = prev.selector?.text?.trim() || 'the button';
            const secs = Math.round(longWait / 1000);
            if (stage === 0) {
              push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `not there yet after "${label}" - waiting up to ${secs}s more for the page to load` });
              this.log(`Run #${run.index + 1}: step ${i + 1} - element not there yet, waiting longer for the page`, run.index);
              this.live(run, `Waiting for the page to load after "${label}"…`);
              await orCut(waitForPageReady(page, longWait, 3000));
              const banner = await dismissConsentBanner(page);
              if (banner) push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `a cookie / consent banner was in the way - ${banner} it` });
              continue; // same i → try this step again, with the longer wait
            }
            // a Submit button is never clicked twice (it could send the form twice) - just wait once more
            let clicked = false;
            if (!prev.isSubmit && prev.selector?.text?.trim()) {
              clicked = await executeStep({ ...ctx, timeoutMs: 5000 }, prev).then(
                () => true,
                () => false,
              );
            }
            push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: clicked ? `still not there - "${label}" didn't seem to work, clicked it again` : `still not there - waiting up to ${secs}s once more` });
            this.log(`Run #${run.index + 1}: step ${i + 1} - still not there${clicked ? `, clicked "${label}" again` : ', waiting once more'}`, run.index);
            await orCut(waitForPageReady(page, longWait, 3000));
            if (clicked) await orCut(page.waitForTimeout(between(1000, 2000)));
            readyUrl = page.url();
            continue; // same i → try this step again
          }
          // a button or a field that isn't there (or won't keep its text), e.g. on a page that's still loading:
          // look once more with the longer wait; still nothing → the run pauses for you here. It never goes
          // on to the next step (Continue…) without it - those steps can't work without it.
          const btnText = step.selector?.text?.trim();
          const isField = ['fill', 'select', 'check', 'uncheck'].includes(step.action);
          const what = isField ? `the ${fieldName(step)} field` : btnText ? `"${btnText}"` : 'the button';
          const missing = !manualStep && !step.optional && /^Element not (found|filled)/.test((e as Error).message) && (isField || step.action === 'click');
          if (missing && patience.has(i) && !this.isHeadless()) {
            // still not there after the longer wait: pause for you (the run doesn't go on, and doesn't fail either)
            const filled = /^Element not filled/.test((e as Error).message);
            const msg = filled ? `${what} didn't keep the text` : `${what} not found on the page`;
            push({ stepIndex: i, action: step.action, field: step.field, status: 'failed', message: `${msg} - ${(e as Error).message.split('\n')[0]}` });
            this.handOver(
              run,
              i,
              isField
                ? `${msg[0].toUpperCase()}${msg.slice(1)}. Press “Resume auto” to look for it again, or fill it in the browser yourself and press “Skip” then “Resume auto”.`
                : `${msg}. Click it in the browser yourself and press “Skip” then “Resume auto” - or fix the page and press “Resume auto” to look for it again.`,
              `${msg} - paused for you`,
            );
            patience.delete(i); // after "Resume auto" it gets the same tries again
            continue;
          }
          if (missing && !patience.has(i)) {
            patience.set(i, 1);
            push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `${what} not found yet - waiting up to ${Math.round(longWait / 1000)}s more for the page, then trying again` });
            this.live(run, `Looking for ${what}…`);
            await orCut(waitForPageReady(page, longWait, 3000));
            const banner = await dismissConsentBanner(page);
            if (banner) push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `a cookie / consent banner was in the way - ${banner} it` });
            continue; // same i → try once more, with the longer wait
          }
          // the site didn't load at all (slow / dead proxy exit): start over in a fresh browser with the next proxy
          if (!manualStep && step.action === 'goto' && /timeout|net::ERR_/i.test((e as Error).message)) {
            const n = (this.loadRestarts.get(run.index) ?? 0) + 1;
            if (n <= 2) {
              this.loadRestarts.set(run.index, n);
              const why = (e as Error).message.split('\n')[0].replace(/^page\.goto:\s*/, '');
              push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `the site didn't load (${why}) - starting over with the next proxy (${n}/2)` });
              this.log(`Run #${run.index + 1}: site didn't load - restarting with the next proxy (${n}/2)`, run.index);
              throw new RestartRun('next', `the site didn't load (${why}) - started over (${n}/2)`);
            }
          }
          if (!manualStep && step.field === 'otp' && triedCodes.size && !this.isHeadless() && /No verification code arrived/.test((e as Error).message)) {
            push({ stepIndex: i, action: step.action, field: step.field, status: 'failed', message: (e as Error).message.split('\n')[0] });
            this.handOver(run, i, `No newer code arrived after "Wrong code". Enter a code yourself (or press "Resend code" in the browser), then press “Skip” and “Resume auto” - or “Resume auto” to read the mailbox again.`, 'no newer code after "Wrong code" - paused for you');
            continue;
          }
          if (step.optional) {
            push({ stepIndex: i, action: step.action, field: step.field, status: 'skipped', message: `optional: ${(e as Error).message}`, ms: Date.now() - t0 });
            i++;
            continue;
          }
          run.failedStep = i;
          throw e;
        } finally {
          watch?.stop();
          gateWatch?.stop();
          stepSignal = undefined;
          runCtl.busyAt = undefined;
        }
        // "Join Now" clicked: the "Join" pop-up (or its "Select a province" question) must open before the run
        // goes on to the email step. Not within ~4s → click it again; still nothing → start over, same proxy.
        const joinText = step.selector?.text?.trim() ?? '';
        if (!manualStep && !cutSeen && step.action === 'click' && !step.isSubmit && JOIN_BUTTON.test(joinText)) {
          this.live(run, `Waiting for the "Join" pop-up…`);
          let opened = await orCut(waitForJoinOpened(page, between(3000, 4000)));
          if (!opened && !cutSeen) {
            push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `the "Join" pop-up didn't open - clicking "${joinText}" again` });
            this.log(`Run #${run.index + 1}: step ${i + 1} - "Join" pop-up didn't open, clicking "${joinText}" again`, run.index);
            await orCut(executeStep({ ...ctx, timeoutMs: 5000 }, step).catch(() => undefined));
            if (!cutSeen) opened = await orCut(waitForJoinOpened(page, between(3000, 4000)));
          }
          if (!opened && !cutSeen) {
            const n = (this.joinRestarts.get(run.index) ?? 0) + 1;
            if (n <= MAX_JOIN_RESTARTS) {
              this.joinRestarts.set(run.index, n);
              push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `still no "Join" pop-up after a second click - starting the run over, same proxy (${n}/${MAX_JOIN_RESTARTS})` });
              this.log(`Run #${run.index + 1}: no "Join" pop-up after 2 clicks - restarting, same proxy (${n}/${MAX_JOIN_RESTARTS})`, run.index);
              throw new RestartRun('same', `no "Join" pop-up after clicking "${joinText}" twice - started over (${n}/${MAX_JOIN_RESTARTS})`);
            }
            // started over enough times: never go on to the email step without the pop-up - pause for you
            if (!this.isHeadless()) {
              const msg = `the "Join" pop-up didn't open (clicked "${joinText}" twice, started over ${MAX_JOIN_RESTARTS} times)`;
              this.handOver(run, i, `${msg[0].toUpperCase()}${msg.slice(1)}. Open it in the browser yourself, then press “Skip” and “Resume auto” - or use “Restart”.`, `${msg} - paused for you`);
              continue; // same i (the "Join Now" step)
            }
            run.failedStep = i;
            throw new Error(`The "Join" pop-up didn't open after clicking "${joinText}" (tried ${MAX_JOIN_RESTARTS + 1} times)`);
          }
          if (opened) this.joinRestarts.delete(run.index);
        }
        // let the site answer the submit before judging the page (an old error message may still be on screen)
        if (net) await net.settle(brisk ? 5000 : 10000, brisk ? 300 : 500);
        // "Too many failed log in attempts" after the email's (or the code's) Continue: the site blocked this email
        // for now - mark it used, go on with the next unused Outlook account; none left (or 3 swaps) → pause for you
        const clicksAfter = (k: number) => k >= 0 && i > k && step.action === 'click' && steps.slice(k + 1, i + 1).every((s) => s.action === 'click');
        if (!manualStep && !dryRun && !cutSeen && emailIdx >= 0 && (clicksAfter(emailIdx) || clicksAfter(otpIdx))) {
          const emailBoxGone = async () => !(await page.locator('input[type="email"], input[autocomplete="email"], input[name*="email" i]').first().isVisible().catch(() => false));
          // after the code: the code boxes gone means the site took it and moved on - no message coming
          const codeBoxGone = async () => !(await page.locator('[data-lh-otp], input[autocomplete="one-time-code"]').count().catch(() => 0));
          const blockedMsg = await orCut(tooManyAttemptsShown(page, clicksAfter(otpIdx) ? 1500 : 3500, clicksAfter(otpIdx) ? codeBoxGone : emailBoxGone));
          if (blockedMsg && !cutSeen) {
            const old = run.identity.email;
            if (markInboxUsed(old, `${this.batch.configName} #${run.index + 1} - "${blockedMsg}"`)) this.log(`Run #${run.index + 1}: ${old} marked used - "${blockedMsg}"`, run.index);
            emailSwaps++;
            const next = emailSwaps <= 3 ? await claimMailbox(findMailbox(old)?.kind ?? this.mailSource()).catch(() => null) : null;
            // the code page has no email box: start the flow over (same browser); else back to the email step
            const back = clicksAfter(otpIdx) ? 0 : emailIdx;
            if (!next) {
              const why = emailSwaps > 3 ? 'it happened with 3 emails in a row' : 'no other unused, signed-in Outlook account is free';
              if (this.isHeadless()) {
                run.failedStep = i;
                throw new Error(`"${blockedMsg}" for ${old} (marked used) - ${why}`);
              }
              push({ stepIndex: i, action: step.action, field: step.field, status: 'failed', message: `"${blockedMsg}" for ${old} (marked used) - ${why} - paused for you` });
              this.handOver(run, back, `The site said "${blockedMsg}" for ${old} - it's marked used, and ${why}. Add or sign in an Outlook account, then use “Switch email” and “Resume auto”.`, `"${blockedMsg}" - no email to switch to, paused for you`);
              i = back;
              continue;
            }
            run.identity.email = next;
            if (!otpOverridden()) primeMailbox(next);
            if (run.recordId) {
              try {
                this.opts.onEmailSwitched?.(run.recordId, old, next);
              } catch {
                /* the run goes on with the new address anyway */
              }
            }
            triedCodes.clear();
            codeRetries = 0;
            push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `"${blockedMsg}" for ${old} - marked it used, going on with ${next} (${emailSwaps}/3)` });
            this.log(`Run #${run.index + 1}: "${blockedMsg}" - email switched ${old} → ${next}`, run.index);
            this.live(run, `Switched to ${next} - typing it in…`);
            i = back;
            readyUrl = page.url();
            continue;
          }
        }
        // the click(s) right after the verification code: "Wrong code" → take the newest code from the mailbox and
        // enter it again (a code mailed earlier was replaced by a newer one); after 3 tries the run pauses for you
        if (!manualStep && !dryRun && !cutSeen && otpIdx >= 0 && i > otpIdx && step.action === 'click' && steps.slice(otpIdx + 1, i + 1).every((s) => s.action === 'click')) {
          const wrong = await orCut(wrongCodeShown(page, 4000));
          if (wrong && !cutSeen) {
            const bad = run.identity.otp ? String(run.identity.otp) : '';
            if (bad) triedCodes.add(bad.toUpperCase());
            codeRetries++;
            if (codeRetries > 3 && !this.isHeadless()) {
              push({ stepIndex: i, action: step.action, field: step.field, status: 'failed', message: `the site said "${wrong}" again (code ${bad}) - paused for you` });
              this.handOver(run, otpIdx, `The site keeps saying "${wrong}". Enter the code from the mailbox yourself, then press “Skip” and “Resume auto”.`, `"${wrong}" 3 times - paused for you`);
              i = otpIdx;
              continue;
            }
            if (codeRetries > 3) {
              run.failedStep = i;
              throw new Error(`The site said "${wrong}" for every code (${[...triedCodes].join(', ')})`);
            }
            push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `"${wrong}" for ${bad || 'the code'} - taking the newest code from the mailbox and entering it again (${codeRetries}/3)` });
            this.log(`Run #${run.index + 1}: "${wrong}" for ${bad} - getting a newer code (${codeRetries}/3)`, run.index);
            i = otpIdx;
            readyUrl = page.url();
            continue;
          }
        }
        // a click that moves the form on: let the site finish processing that page before the next step
        if (pace.enabled && !manualStep && step.action === 'click' && (ruleStep || PAGE_BUTTON.test((step.selector?.text ?? '').trim()))) {
          await orCut(waitForPageReady(page, config.stepTimeoutMs, brisk ? 1000 : 3000));
          if (!cutSeen) await orCut(page.waitForTimeout(brisk ? between(300, 700) : between(pace.afterClickMinMs ?? 1500, pace.afterClickMaxMs ?? 3500)));
        }
        if (step.waitAfterMs && !cutSeen) await orCut(page.waitForTimeout(step.waitAfterMs));
        if (cutSeen) {
          // the step itself is done - go on to the panel's command from the next step
          i++;
          continue;
        }
        if (step.action === 'goto') readyUrl = page.url();
        else if (page.url() !== readyUrl) {
          await waitForPageReady(page, config.stepTimeoutMs);
          readyUrl = page.url();
        }

        // edge-case rules
        if (failSeen) {
          run.failedStep = i;
          throw ruleFailure(failSeen);
        }
        if (ruleStep || rules.some((r) => r.enabled && r.checkAfter === 'everyStep')) {
          const hit = await detectRule(page, rules, ruleStep ? 'submit' : 'everyStep', fired, failNow);
          if (hit) {
            const n = (retries.get(hit.id) ?? 0) + 1;
            retries.set(hit.id, n);
            fired.add(hit.id);
            if (hit.action === 'fail') {
              run.failedStep = i;
              throw ruleFailure(hit);
            }
            if (n > hit.maxRetries) {
              const why = `Rule "${hit.name}" triggered (gave up after ${hit.maxRetries} ${hit.action === 'login' ? 'tries' : 'retries'})`;
              if ((hit.action === 'retry' || hit.action === 'login') && !this.isHeadless()) {
                this.handOver(run, i, `${why} - sort it out in the browser, then press “Resume auto” (or run / skip steps yourself).`, `${why} - paused for you`);
                continue;
              }
              run.failedStep = i;
              throw new Error(why);
            }
            if (hit.action === 'retry') {
              const wait = hit.waitMs ?? 4000;
              push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `"${hit.name}" → clicking again in ${Math.round(wait / 1000)}s (retry ${n}/${hit.maxRetries})` });
              this.log(`Run #${run.index + 1}: rule "${hit.name}" → retrying step ${i + 1} (${n}/${hit.maxRetries})`, run.index);
              await page.waitForTimeout(wait);
              continue; // same i → repeat this step
            }
            if (hit.action === 'login') {
              push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `"${hit.name}" → logging in with the same email + password` });
              this.log(`Run #${run.index + 1}: rule "${hit.name}" → logging in as ${run.identity.email}`, run.index);
              const clickPace: [number, number] = [pace.afterClickMinMs ?? 1500, pace.afterClickMaxMs ?? 3500];
              try {
                await logInInstead(ctx, {
                  beforeClick: pace.enabled ? [pace.stepMinMs, pace.stepMaxMs] : [500, 1000],
                  afterClick: clickPace,
                  say: (m) => {
                    this.live(run, `Logging in: ${m}…`);
                    this.log(`Run #${run.index + 1}: log in - ${m}`, run.index);
                  },
                });
              } catch (e) {
                const why = (e as Error).message.split('\n')[0];
                if (this.isHeadless()) {
                  run.failedStep = i;
                  throw new Error(`Logging in after "already an account" failed: ${why}`);
                }
                this.handOver(run, i + 1, `Log in got stuck: ${why}. Finish logging in in the browser, then press “Resume auto” to carry on from step ${i + 2}.`, `log in got stuck (${why}) - paused for you`);
                i++;
                continue;
              }
              push({ stepIndex: i, action: step.action, field: step.field, status: 'ok', message: 'logged in with the same email + password - carrying on with the next step' });
              readyUrl = page.url();
              i++;
              continue;
            }
            if (record) {
              // never silently replace data the user typed in - fail the row so it can be fixed on the Test data tab
              run.failedStep = i;
              throw new Error(
                this.opts.dataset
                  ? `Rule "${hit.name}" triggered - the site rejected this row's data; fix it on the Test data tab and run it again`
                  : `Rule "${hit.name}" triggered - the site rejected the values you entered; change them and run the test again`,
              );
            }
            const before = hit.regenerate.map((f) => `${f}`).join(', ');
            regenerateFields(run.identity, hit.regenerate, data, run.index);
            if (hit.regenerate.includes('email')) {
              const old = run.identity.email;
              run.identity.email = await claimMailbox(findMailbox(old)?.kind ?? this.mailSource());
              releaseInbox(old); // not used by a successful run: free for another one
            }
            push({ stepIndex: i, action: step.action, field: step.field, status: 'rule', message: `"${hit.name}" → regenerated ${before}, retry ${n}/${hit.maxRetries}` });
            this.log(`Run #${run.index + 1}: rule "${hit.name}" → new ${before}: ${run.identity.email}`, run.index);
            // re-fill every earlier step that uses a regenerated field, then repeat this submit
            for (let j = 0; j < i; j++) {
              const s = steps[j];
              // the signature is built from the names, so it is re-filled whenever a name changes
              const uses = s.field === 'eSignature' ? ['eSignature', 'firstName', 'lastName'] : [s.field];
              const namesChanged = hit.regenerate.includes('eSignature') && ['firstName', 'lastName'].includes(s.field);
              if (!uses.some((f) => hit.regenerate.includes(f as typeof s.field)) && !namesChanged) continue;
              try {
                const value = await executeStep(ctx, s);
                push({ stepIndex: j, action: s.action, field: s.field, status: 'ok', value, message: 're-filled' });
              } catch (e) {
                push({ stepIndex: j, action: s.action, field: s.field, status: 'skipped', message: `re-fill failed: ${(e as Error).message}` });
              }
            }
            continue; // same i → re-run the submit step
          }
        }
        } catch (e) {
          if (e instanceof RuleFailure) throw e; // "fail the run" → end it now, even mid-recovery / in manual mode
          if (e instanceof RestartRun) throw e; // start over (handled around the whole run)
          // in manual mode a failed step doesn't end the run: it stays on that step so you can
          // fix things in the browser, then run it again, skip it, or finish the run yourself
          // the check may have popped up while this step was running (e.g. after a click)
          if (!isManual() && !this.stopped && (await this.handOverIfHumanCheck(run, page, i, interrupted))) {
            run.failedStep = undefined;
            continue;
          }
          if (!isManual() && !this.stopped && recovering() && !this.isHeadless()) {
            run.failedStep = undefined;
            const msg = (e as Error).message.split('\n')[0];
            push({ stepIndex: i, action: step.action, field: step.field, status: 'failed', message: msg });
            this.handOver(run, i, `Step ${i + 1} got stuck: ${msg}. Fix it in the browser, then press “Resume auto” (or run / skip steps yourself).`, 'stuck after the log-in recovery - paused for you');
            continue;
          }
          if (!isManual() || this.stopped) throw e;
          run.failedStep = undefined;
          const msg = (e as Error).message.split('\n')[0];
          push({ stepIndex: i, action: step.action, field: step.field, status: 'failed', message: `${msg} - waiting for you (manual)` });
          this.log(`Run #${run.index + 1}: step ${i + 1} failed in manual mode - waiting for you`, run.index);
          continue;
        }
        i++;
      }

      if (manualResult || runCtl.finished) return finishedByYou();

      // result page: after the last step keep watching for the outcome ("Our Terms" → tick + Continue,
      // "Choose a deposit" → success, "We couldn't verify you" → fail). Only real runs reach this far.
      const endRules = rules.filter((r) => r.enabled && isEndRule(r) && r.action !== 'ignore');
      const goal = endRules.find((r) => r.action === 'success');
      let reachedGoal = !!signedInEarly;
      if (!dryRun && reachedEnd && endRules.length && !reachedGoal) {
        const last = Math.max(0, steps.length - 1);
        const clickPace: [number, number] = [pace.afterClickMinMs ?? 1500, pace.afterClickMaxMs ?? 3500];
        // no "Welcome back" toast? The site's header then shows the profile icon instead of "Sign in": that's a
        // made account too (seen twice in a row, so a header that's still loading doesn't count)
        let headerHits = 0;
        let headerBusy = false;
        if (goal)
          headerWatch = setInterval(() => {
            if (headerBusy || page.isClosed()) return;
            headerBusy = true;
            void signedInHeader(page)
              .then((ok) => void (headerHits = ok ? headerHits + 1 : 0))
              .catch(() => void (headerHits = 0))
              .finally(() => void (headerBusy = false));
          }, 700);
        for (;;) {
          if (this.stopped) throw new Error('Stopped');
          if (runCtl.restart) throw new RestartRun(runCtl.restart);
          if (runCtl.finished) return finishedByYou();
          if (isManual()) {
            // taken over while waiting for the result page: wait for "Mark done / failed" (or "Resume auto")
            cutSeen = false;
            const g = await this.gate(run, steps.length, steps.length, failNow);
            if (g.kind === 'finish') return finishedByYou();
            continue;
          }
          this.live(run, 'Waiting for the result page…');
          cutSeen = false;
          // a "run succeeded" toast may have come and gone already (caught by the page itself)
          const flashGoal = () =>
            failSeen ?? endRules.find((r) => r.action === 'success' && flashed.has(r.id) && (!r.onlyAfter || fired.has(r.onlyAfter))) ?? (goal && headerHits >= 2 ? goal : undefined);
          const hit = await orCut(detectRule(page, rules, 'end', fired, flashGoal));
          if (cutSeen) continue; // a live-panel button was pressed - handled at the top of the loop
          if (!hit) {
            if (goal) {
              run.failedStep = last;
              throw new Error(`Rule "${goal.name}": the page didn't show up within ${Math.round(goal.timeoutMs / 1000)}s`);
            }
            break;
          }
          fired.add(hit.id);
          if (hit.action === 'success') {
            const byHeader = hit === goal && headerHits >= 2 && !flashed.has(hit.id);
            push({ stepIndex: last, action: steps[last].action, field: steps[last].field, status: 'rule', message: byHeader ? 'signed in: the header shows the profile icon instead of "Sign in" → run succeeded' : `"${hit.name}" → run succeeded` });
            this.log(`Run #${run.index + 1}: rule "${hit.name}" → success`, run.index);
            reachedGoal = true;
            if (headerWatch) clearInterval(headerWatch);
            break;
          }
          if (hit.action === 'acceptTerms' || hit.action === 'jobInfo' || hit.action === 'clickContinue') {
            const n = (retries.get(hit.id) ?? 0) + 1;
            retries.set(hit.id, n);
            if (n > Math.max(1, hit.maxRetries)) {
              run.failedStep = last;
              throw new Error(`Rule "${hit.name}" triggered (still on that page after ${n - 1} tries)`);
            }
            const what = {
              acceptTerms: ['ticking the boxes and clicking Continue', 'Terms'],
              jobInfo: ['picking the job again, Continue, "This information is correct"', 'Information update'],
              clickContinue: ['clicking Continue', hit.name.split('→')[0].trim()],
            }[hit.action];
            push({ stepIndex: last, action: steps[last].action, field: steps[last].field, status: 'rule', message: `"${hit.name}" → ${what[0]}` });
            const ropts = {
              beforeClick: (pace.enabled ? [pace.stepMinMs, pace.stepMaxMs] : [500, 1000]) as [number, number],
              afterClick: clickPace,
              say: (m: string) => {
                this.live(run, `${what[1]}: ${m}…`);
                this.log(`Run #${run.index + 1}: ${what[1].toLowerCase()} - ${m}`, run.index);
              },
            };
            try {
              if (hit.action === 'acceptTerms') await acceptTerms(ctx, ropts);
              else if (hit.action === 'clickContinue') await clickContinue(ctx, ropts);
              else await updateJobInfo(ctx, ropts, steps, (s) => !s.when || conditionValue(s.when.field, run.identity!) === s.when.equals);
            } catch (e) {
              run.failedStep = last;
              throw new Error(`Rule "${hit.name}": ${(e as Error).message.split('\n')[0]}`);
            }
            await waitForPageReady(page, config.stepTimeoutMs, 3000).catch(() => {});
            // the page may take a moment to move on - don't treat it as "still on that page" straight away
            for (const until = Date.now() + 8000; Date.now() < until && (await matchRuleNow(page, [hit])); ) await page.waitForTimeout(500);
            continue; // keep waiting for the result
          }
          if (hit.action === 'retry') {
            // e.g. "We've got an issue on our end…" after "Verify my identity" → click that button again
            const n = (retries.get(hit.id) ?? 0) + 1;
            retries.set(hit.id, n);
            let k = steps.length - 1;
            while (k > 0 && steps[k].action !== 'click') k--;
            const btn = steps[k];
            if (n > hit.maxRetries || btn?.action !== 'click') {
              run.failedStep = last;
              throw new Error(`Rule "${hit.name}" triggered (gave up after ${hit.maxRetries} retries)`);
            }
            const wait = hit.waitMs ?? 4000;
            push({ stepIndex: k, action: btn.action, field: btn.field, status: 'rule', message: `"${hit.name}" → clicking "${btn.selector?.text ?? 'the button'}" again in ${Math.round(wait / 1000)}s (retry ${n}/${hit.maxRetries})` });
            this.log(`Run #${run.index + 1}: rule "${hit.name}" → clicking step ${k + 1} again (${n}/${hit.maxRetries})`, run.index);
            await page.waitForTimeout(wait);
            try {
              await executeStep(ctx, btn);
            } catch (e) {
              run.failedStep = k;
              throw new Error(`Rule "${hit.name}": couldn't click "${btn.selector?.text ?? 'the button'}" again - ${(e as Error).message.split('\n')[0]}`);
            }
            await waitForPageReady(page, config.stepTimeoutMs, 3000).catch(() => {});
            await page.waitForTimeout(between(...clickPace));
            // the old message may still be on screen while the site works on the new click - give it time to go away
            for (const until = Date.now() + 8000; Date.now() < until && (await matchRuleNow(page, [hit])); ) await page.waitForTimeout(500);
            continue; // keep waiting for the result
          }
          // "fail the run" (or any other rule that shows up on the result page)
          run.failedStep = last;
          throw ruleFailure(hit);
        }
      }
      if (failSeen) {
        run.failedStep = Math.max(0, steps.length - 1);
        throw ruleFailure(failSeen);
      }

      if (!dryRun && reachedEnd && !reachedGoal && config.success.kind !== 'none' && config.success.value) {
        const { kind, value, timeoutMs } = config.success;
        if (kind === 'urlContains') await page.waitForURL((u) => u.href.includes(value), { timeout: timeoutMs });
        else if (kind === 'text') await page.getByText(value).first().waitFor({ state: 'visible', timeout: timeoutMs });
        else await page.locator(value).first().waitFor({ state: 'visible', timeout: timeoutMs });
      }
      // breeder runs: the account is made - now open this run's breeder profile, let it load, stay 3 s
      const target = run.breeder;
      if (target && !dryRun) {
        const last = Math.max(0, steps.length - 1);
        run.accountMadeAt = new Date().toISOString(); // from here on the email has an account, whatever happens next
        // signed in: the breeder's profile is only read (the "Call" number) - no photos, video or fonts through the proxy
        trim.signedIn = true; // fonts too from here on
        if (run.proxy && !trim.heavy) {
          trim.heavy = true;
          push({ stepIndex: last, action: 'goto', field: 'none', status: 'rule', message: 'signed in - photos, video and fonts are no longer loaded (saves proxy data)' });
        }
        if (this.stopped) throw new Error('Stopped');
        this.live(run, `Opening ${target.name}'s profile…`);
        this.log(`Run #${run.index + 1}: opening breeder profile ${target.url}`, run.index);
        const t0 = Date.now();
        try {
          await openProfile(page, target, last);
        } catch (e) {
          run.failedStep = last;
          throw new Error(`Couldn't open ${target.name}'s profile (${target.url}): ${(e as Error).message.split('\n')[0]}`);
        }
        run.breederVisitedAt = new Date().toISOString(); // the profile loaded
        // stay 3 s on it - but "Take over" (or Mark done / failed, Restart, Stop) wins: then the run waits for you
        for (let stayed = 0; stayed < 3000; ) {
          if (this.stopped) throw new Error('Stopped');
          if (runCtl.restart) throw new RestartRun(runCtl.restart);
          if (runCtl.finished) return finishedByYou();
          if (isManual()) {
            push({ stepIndex: last, action: 'goto', field: 'none', status: 'rule', message: `taken over on ${target.name}'s profile - waiting for you` });
            this.live(run, `On ${target.name}'s profile - taken over by you`);
            const g = await this.gate(run, steps.length, steps.length, failNow);
            if (g.kind === 'finish') return finishedByYou();
            if (isManual()) continue; // still yours (e.g. a step was moved) - keep waiting
            stayed = 0; // "Resume auto": 3 s more on the profile, then done
            continue;
          }
          await page.waitForTimeout(200);
          stayed += 200;
        }
        push({ stepIndex: last, action: 'goto', field: 'none', status: 'rule', message: `opened ${target.name}'s profile and stayed 3 s`, ms: Date.now() - t0 });

        // the breeder's phone: "Call" → "Phone details" pop-up → the number, sent back to Airbreed
        if (this.stopped) throw new Error('Stopped');
        this.live(run, `Looking for ${target.name}'s phone…`);
        const t1 = Date.now();
        const got = await readBreederPhone(page);
        if (!got.hasCall) {
          run.breederPhone = { phone: null, phones: [] };
          run.note = 'No phone available - the profile has no "Call" button';
          push({ stepIndex: last, action: 'click', field: 'none', status: 'rule', message: 'no "Call" button on the profile - no phone available', ms: Date.now() - t1 });
          this.log(`Run #${run.index + 1}: ${target.name} - no phone available (no "Call" button)`, run.index);
        } else if (!got.phones.length) {
          run.failedStep = last;
          throw new Error(`Pressed "Call" on ${target.name}'s profile but couldn't read a phone number from the pop-up`);
        } else {
          const phone = got.phones[0];
          run.breederPhone = { phone, phones: got.phones };
          push({ stepIndex: last, action: 'click', field: 'none', status: 'ok', message: `phone ${got.phones.join(', ')} read from the "Call" pop-up`, ms: Date.now() - t1 });
          this.live(run, `Saving ${phone} to Airbreed…`);
          try {
            if (!this.opts.syncPhone) throw new Error('phone sync is not available here');
            const r = await this.opts.syncPhone(target, phone);
            run.breederPhone.sync = r.result;
            run.breederPhone.portalPhone = r.phone_number;
            const msg = r.result === 'saved' ? `phone ${phone} saved to Airbreed` : `Airbreed already had ${r.phone_number ?? 'a number'} for this breeder - kept that one`;
            push({ stepIndex: last, action: 'click', field: 'none', status: 'ok', message: msg });
            this.log(`Run #${run.index + 1}: ${target.name} - ${msg}`, run.index);
          } catch (e) {
            // the number is kept with the breeder's record - "Sync" on the Breeders screen tries again
            run.breederPhone.sync = 'failed';
            run.breederPhone.syncError = (e as Error).message.split('\n')[0];
            run.note = `Phone ${phone} found but not saved to Airbreed: ${run.breederPhone.syncError}`;
            push({ stepIndex: last, action: 'click', field: 'none', status: 'rule', message: `phone ${phone} not saved to Airbreed: ${run.breederPhone.syncError}` });
            this.log(`Run #${run.index + 1}: ${target.name} - phone ${phone} NOT saved to Airbreed: ${run.breederPhone.syncError}`, run.index);
          }
        }
      }
      run.status = dryRun ? 'dry-run-ok' : 'success';
    } catch (e) {
      if ((e instanceof RestartRun || runCtl.restart) && !this.stopped) {
        restartAs = runCtl.restart ?? (e as RestartRun).proxy;
        restartWhy = runCtl.restart ? 'restarted by you' : (e as RestartRun).why;
        return; // (the finally below closes this browser; the run starts over after it)
      }
      if (runCtl.finished && !this.stopped) {
        // "Mark done / failed" pressed while something was still going on - your call wins over that error
        finishedByYou();
        return;
      }
      // a run cut short by Stop counts as failed (its test-data row too); runs that never started stay "stopped"
      run.status = 'failed';
      if (e instanceof RuleFailure && e.rule?.markEmailUsed && !this.stopped) burntBy = e.rule;
      run.error = this.stopped ? 'Stopped by you' : (e as Error).message.split('\n')[0];
      if (this.stopped) {
        this.cutShort = true;
        run.failedStep = undefined;
      }
      if (run.failedStep !== undefined) {
        const s = steps[run.failedStep];
        run.log.push({ stepIndex: run.failedStep, action: s.action, field: s.field, status: 'failed', message: run.error, ms: 0 });
        // what the page actually contained when the step gave up (for "Copy report")
        if (openedPage && !this.stopped) {
          run.diag = await Promise.race([
            collectPageDiag(openedPage),
            new Promise<undefined>((r) => setTimeout(() => r(undefined), 8000)),
          ]).catch(() => undefined);
        }
      }
      this.log(`Run #${run.index + 1} FAILED: ${run.error}`, run.index);
    } finally {
      failWatch?.stop();
      pauseWatch?.stop();
      if (headerWatch) clearInterval(headerWatch);
      if (restartAs) {
        // starting over: close this attempt's browser and nothing else (no screenshot, row update or IP rotation)
        this.ctl.delete(run.index);
        if (context) {
          await context.close().catch(() => {});
          this.contexts.delete(context);
        }
        this.save(true);
        // eslint-disable-next-line no-unsafe-finally
        return this.runOne(run, used, restartAs, restartWhy);
      }
      run.finalUrl = openedPage?.url();
      // (no screenshot of the final page any more - not needed)
      run.finishedAt = new Date().toISOString();
      run.waiting = false;
      this.ctl.delete(run.index);
      this.lastEndedByYou = byYou || this.stopped;
      this.live(run);
      if (run.proxy && blocked) {
        run.proxy.blocked = blocked;
        this.log(`Run #${run.index + 1}: ${blocked} file(s) not loaded through the proxy (ads, trackers, Google/Facebook${trim.heavy ? ', photos, video, fonts' : ''})`, run.index);
      }
      // dry run from the app: leave the window open so you can see where it ended
      // (not when you ended it yourself with "Mark done / failed": then it closes straight away)
      if (this.opts.keepOpenMs && dryRun && !this.stopped && !byYou && openedPage && !openedPage.isClosed()) {
        this.save(true);
        this.log(`Run #${run.index + 1}: ${run.status} - the browser stays open so you can look around. Close the window (or press Stop) when you're done.`, run.index);
        await Promise.race([
          openedPage.waitForEvent('close', { timeout: 0 }).catch(() => {}),
          new Promise((r) => setTimeout(r, this.opts.keepOpenMs)),
        ]);
      }
      if (context) {
        await Promise.race([context.close().catch(() => {}), new Promise((r) => setTimeout(r, 8000))]);
        this.contexts.delete(context);
      }
      this.save(true);
      if (run.status !== 'failed') this.log(`Run #${run.index + 1}: ${run.status}`, run.index);
      // a successful run (dry or real) uses up its Temp mail inbox; after a failure the inbox stays free
      // (and so does a failure by a rule set to use it up, e.g. "account put on hold")
      // (a breeder run whose account was made but whose profile didn't open used it up too: the email has an account now)
      const accountMade = run.status === 'failed' && !!run.accountMadeAt;
      // a breeder with no "Call" button gave no phone: the email stays unused, for the next run (it signs in again
      // with it - "Welcome back" - and goes on to that run's breeder)
      const noPhone = run.status === 'success' && !!run.breeder && run.breederPhone?.phone === null;
      if (signupSkipped) {
        /* no email was taken */
      } else if (noPhone) {
        releaseInbox(run.identity!.email);
        this.log(`Run #${run.index + 1}: no phone on the profile - ${run.identity!.email} stays unused for another run`, run.index);
      } else if (run.status === 'success' || run.status === 'dry-run-ok' || (run.status === 'failed' && burntBy) || accountMade) {
        const by = `${this.batch.configName} #${run.index + 1}${burntBy ? ` - ${burntBy.name}` : accountMade ? " - account made, the breeder profile didn't open" : ''}`;
        if (markInboxUsed(run.identity!.email, by)) this.log(`Run #${run.index + 1}: ${sourceLabel(findMailbox(run.identity!.email)?.kind ?? 'tempmail')} ${run.identity!.email} marked used${burntBy ? ` (${burntBy.name})` : ''}`, run.index);
      } else releaseInbox(run.identity!.email);
      if (run.breeder && run.status === 'success' && run.breederVisitedAt) {
        try {
          this.opts.onBreederDone?.(run.breeder, this.batch.id, signupSkipped ? undefined : run.identity?.email, run.breederPhone);
        } catch {
          /* only a record of it */
        }
      }
      if (record && !dryRun && (run.status === 'success' || run.status === 'failed')) {
        try {
          this.opts.onRecordDone?.(record.id, noPhone ? 'new' : run.status === 'success' || run.accountMadeAt ? 'used' : 'failed', run.error, this.batch.id);
        } catch (e) {
          this.log(`Run #${run.index + 1}: could not update the test-data row: ${(e as Error).message}`, run.index);
        }
      }
      // rotate the IP after every automation (provider "change IP" link, if set)
      if (proxyCfg?.rotateUrl.trim() && !this.stopped) {
        try {
          const body = await hitRotateUrl(proxyCfg);
          this.log(`Run #${run.index + 1}: proxy IP rotated${body ? ` - ${body}` : ''}`, run.index);
        } catch (e) {
          this.log(`Run #${run.index + 1}: proxy rotate link failed: ${(e as Error).message}`, run.index);
        }
      }
    }
  }

  /** Pick the next proxy, open the context through it and (optionally) verify the exit IP/country. Tries up to 3 proxies. */
  private async connectViaProxy(run: RunResult, cfg: ProxySettings, openContext: (p?: PwProxy) => Promise<Page>): Promise<Page> {
    const n = run.index + 1;
    // a fresh session id gives a new IP even on the same line, so 3 tries make sense with 1 line too
    const tries = cfg.checkExit ? (cfg.freshSession ? 3 : Math.min(3, Math.max(2, parseProxyList(cfg).ok.length))) : 1;
    const keep = Math.max(1, this.opts.config.concurrency || 1); // the run before + those running next to it
    const want = cfg.expectCountry.trim().toUpperCase();
    let lastErr = '';
    for (let a = 1; a <= tries; a++) {
      if (this.stopped) throw new Error('Stopped');
      const picked = pickProxy(cfg);
      run.proxy = { label: picked.label };
      this.runProxy.set(run.index, { proxy: picked.proxy, label: picked.label });
      const page = await openContext(picked.proxy);
      if (!cfg.checkExit) {
        this.log(`Run #${n}: via proxy ${picked.label}`, run.index);
        // the exit isn't checked, but the fingerprint should still match where the IP is: look it up (never fatal)
        const info = await lookupExit(async (u) => (await page.context().request.get(u, { timeout: 12000 })).json()).catch(() => null);
        if (info) Object.assign(run.proxy, { ip: info.ip, country: info.country, city: info.city });
        if (info && run.fingerprint && fitToExit(run.fingerprint, info)) {
          this.log(`Run #${n}: time zone ${run.fingerprint.timezoneId}, language ${run.fingerprint.locale} - to match the proxy IP (${[info.city, info.country].filter(Boolean).join(', ')})`, run.index);
          this.save();
          return await openContext(picked.proxy);
        }
        return page;
      }
      try {
        const info = await lookupExit(async (u) => (await page.context().request.get(u, { timeout: 15000 })).json());
        Object.assign(run.proxy, { ip: info.ip, country: info.country, city: info.city });
        if (want && info.country !== want) throw new Error(`exit country is ${info.country || '?'} (${info.ip}), expected ${want}`);
        if (recentExitIps.has(info.ip) && a < tries) throw new Error(`same IP as a run just before (${info.ip})`);
        recentExitIps.remember(info.ip, keep);
        this.log(`Run #${n}: via proxy ${picked.label} → ${info.ip} ${[info.city, info.region, info.country].filter(Boolean).join(', ')}`, run.index);
        // the page's clock and language should match where the IP is: open the context again with them
        if (run.fingerprint && fitToExit(run.fingerprint, info)) {
          this.log(`Run #${n}: time zone ${run.fingerprint.timezoneId}, language ${run.fingerprint.locale} - to match the proxy IP`, run.index);
          this.save();
          return await openContext(picked.proxy);
        }
        this.save();
        return page;
      } catch (e) {
        lastErr = (e as Error).message.split('\n')[0];
        this.log(`Run #${n}: proxy ${picked.label} rejected - ${lastErr}${a < tries ? ' - trying the next proxy' : ''}`, run.index);
      }
    }
    throw new Error(`Proxy check failed: ${lastErr}`);
  }
}

/**
 * Before every run (and every restart): no cookies, cache or saved data of the site. A new browser context
 * already starts empty; this makes sure of it - cookies and permissions, and on Chrome / Edge the HTTP cache
 * and the site's storage (local storage, IndexedDB, service workers, cache storage). Never fails the run.
 */
async function clearSiteData(c: BrowserContext, p: Page, siteUrl: string) {
  await c.clearCookies().catch(() => {});
  await c.clearPermissions().catch(() => {});
  if (c.browser()?.browserType().name() !== 'chromium') return; // Firefox / Camoufox: the fresh context is all there is
  try {
    const cdp = await c.newCDPSession(p);
    await cdp.send('Network.clearBrowserCache').catch(() => {});
    await cdp.send('Network.clearBrowserCookies').catch(() => {});
    let origin = '';
    try {
      origin = new URL(siteUrl).origin;
    } catch {
      /* no usable site address */
    }
    if (origin) await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }).catch(() => {});
    await cdp.detach().catch(() => {});
  } catch {
    /* clearing is a safety net only */
  }
}

function valueBlankSafe(field: 'middleName' | 'address2', run: RunResult) {
  return !!run.identity?.[field];
}
