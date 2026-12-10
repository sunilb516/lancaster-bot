import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'playwright';
import { launchBrowser } from '../browser';
import type { PwProxy } from '../proxy';
import { finalSubmitIndex } from '../runner/runner';
import { flows, newId } from '../store';
import type { FieldType, Flow, SelectorSet, Site, Step } from '../types';

// AUTOREG_INJECT is set by the packaged desktop app (bundled build has no import.meta.url)
const INJECT_PATH = process.env.AUTOREG_INJECT ?? fileURLToPath(new URL('./inject.js', import.meta.url));

interface RecordedEvent {
  kind: 'click' | 'fill' | 'select' | 'check' | 'uncheck';
  selector: SelectorSet;
  value?: string;
  field: FieldType;
  isSubmit?: boolean;
  checkRules?: boolean;
  /** picked by clicking an option in a custom dropdown list (selector = the dropdown box) */
  viaOption?: boolean;
  t: number;
}

interface Session {
  flowId: string;
  name: string;
  site: Site;
  steps: Step[];
  lastT: number;
}

export type Emit = (type: string, data: unknown) => void;

export class Recorder {
  private browser?: Browser;
  /** the recording tab (exposed for the automated self-test) */
  page?: Page;
  session: Session | null = null;
  private finishing?: Promise<Flow | null>;

  constructor(private emit: Emit) {}

  status() {
    return this.session ? { recording: true, flowId: this.session.flowId, name: this.session.name, site: this.session.site, steps: this.session.steps } : { recording: false };
  }

  async start(site: Site, name: string, channel?: string, proxy?: PwProxy) {
    if (this.session) throw new Error('Already recording');
    const startPath = (() => {
      const u = new URL(site.url);
      return u.pathname + u.search + u.hash;
    })();
    this.session = {
      flowId: newId(),
      name: name || `Flow ${new Date().toLocaleString()}`,
      site,
      steps: [{ id: newId(), action: 'goto', url: startPath, field: 'none' }],
      lastT: 0,
    };
    this.finishing = undefined;
    try {
      // --start-maximized is a Chromium flag; launchBrowser drops it for Firefox/Camoufox
      this.browser = await launchBrowser(channel, { headless: false, args: ['--start-maximized'] });
      this.emit('log', { msg: `Recorder: browser ${channel ?? 'chromium'}`, t: new Date().toISOString() });
      const context = await this.browser.newContext({ viewport: null, proxy });
      await context.exposeBinding('__autoregRecord', (_src, ev: RecordedEvent) => this.onEvent(ev));
      await context.addInitScript({ path: INJECT_PATH });
      const page = (this.page = await context.newPage());
      this.browser.on('disconnected', () => void this.stop());
      context.on('close', () => void this.stop());
      await page.goto(site.url, { waitUntil: 'domcontentloaded' }).catch((e) => this.emit('log', { msg: `Recorder: could not open ${site.url}: ${e.message}` }));
    } catch (e) {
      this.session = null;
      await this.browser?.close().catch(() => {});
      throw e;
    }
    this.emit('record', this.status());
    return this.status();
  }

  private onEvent(ev: RecordedEvent) {
    const s = this.session;
    if (!s) return;
    const steps = s.steps;
    if (ev.kind === 'select' && ev.viaOption) {
      // custom dropdown: drop the steps that only opened it / typed into its search box - the select step does all that
      let j = steps.length - 1;
      while (j > 0 && steps[j].selector?.css !== ev.selector.css) j--;
      if (j > 0 && steps.slice(j + 1).every((x) => x.action === 'fill' && x.field === 'none')) steps.splice(j);
    }
    const last = steps[steps.length - 1];
    const sameEl = last?.selector?.css === ev.selector.css;

    // a type-to-search dropdown reports its final text once it loses focus - already covered by the select step
    if (ev.kind === 'fill' && sameEl && last.action === 'select') return;

    // a code typed into one box per digit: ONE "verification code" step on the first box
    if (ev.kind === 'fill' && ev.field === 'otp' && last?.action === 'fill' && last.field === 'otp' && !sameEl && (ev.value ?? '').length <= 1) {
      last.value = `${last.value ?? ''}${ev.value ?? ''}`;
      s.lastT = ev.t;
      this.emit('record', this.status());
      return;
    }
    if (ev.kind === 'fill' || ev.kind === 'select') {
      if (sameEl && last.action === ev.kind) {
        last.value = ev.value;
      } else {
        let field = ev.field;
        // a second password/email field is the confirmation one
        if (field === 'password' && steps.some((x) => x.field === 'password' && x.selector?.css !== ev.selector.css)) field = 'confirmPassword';
        if (field === 'email' && steps.some((x) => x.field === 'email' && x.selector?.css !== ev.selector.css)) field = 'confirmEmail';
        const step: Step = { id: newId(), action: ev.kind, selector: ev.selector, field, value: ev.value };
        if (field === 'jobIndustry' || field === 'jobTitle') step.when = { field: 'jobStatus', equals: 'Employed' };
        if (field === 'middleName' || field === 'address2') step.optional = true;
        if (field === 'dob') step.format = 'MM/DD/YYYY';
        if (field === 'otp') step.format = '6';
        steps.push(step);
      }
    } else if (ev.kind === 'click') {
      if (sameEl && last.action === 'click' && ev.t - s.lastT < 400) return; // double event
      steps.push({ id: newId(), action: 'click', selector: ev.selector, field: 'none', isSubmit: !!ev.isSubmit, checkRules: !!ev.checkRules });
    } else {
      if (sameEl && (last.action === 'check' || last.action === 'uncheck')) {
        // radio/checkbox toggled again → keep final state
        last.action = ev.kind;
      } else steps.push({ id: newId(), action: ev.kind, selector: ev.selector, field: 'none' });
    }
    s.lastT = ev.t;
    this.emit('record', this.status());
  }

  /** Save the flow and close the recording browser. Safe to call more than once. */
  stop(): Promise<Flow | null> {
    if (!this.session) return this.finishing ?? Promise.resolve(null);
    if (this.finishing) return this.finishing;
    const s = this.session;
    this.finishing = (async () => {
      const now = new Date().toISOString();
      // only the last submit-looking click is the real "create account" submit; earlier ones
      // (e.g. a "Join now" button that just opens the form) become normal clicks that still check rules
      const last = finalSubmitIndex(s.steps);
      s.steps.forEach((x, i) => {
        if (x.isSubmit && i !== last) Object.assign(x, { isSubmit: false, checkRules: true });
      });
      const flow: Flow = { id: s.flowId, name: s.name, siteId: s.site.id, steps: s.steps, createdAt: now, updatedAt: now };
      flows.save(flow);
      this.session = null;
      await this.browser?.close().catch(() => {});
      this.browser = undefined;
      this.emit('record', { recording: false, savedFlowId: flow.id });
      return flow;
    })();
    return this.finishing;
  }
}
