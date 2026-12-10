// Plain-text report of one run, made to be pasted into a chat / ticket for troubleshooting.
// Personal data is left out: typed values, the run's identity, passwords, proxy credentials and
// URL query strings never appear.
import type { Batch, Flow, Identity, RunResult, SelectorSet, Step } from './types';
import { APP_NAME } from './variant';

const stripQuery = (u?: string) => (u ?? '').replace(/[?#].*$/, '');

/** Every identity value (and common re-formattings of it) → "[hidden]". */
function redactor(id?: Identity) {
  const vals = new Set<string>();
  if (id) {
    const add = (v?: string | number) => {
      const s = String(v ?? '').trim();
      if (s.length >= 3) vals.add(s);
    };
    [id.email, id.password, id.firstName, id.middleName, id.lastName, id.address1, id.address2, id.city, id.postalCode, id.postalCode.replace(/\s/g, ''), id.mobile].forEach(add);
    const m = id.mobile.replace(/\D/g, '');
    if (m.length === 10) [`${m.slice(0, 3)}-${m.slice(3, 6)}-${m.slice(6)}`, `(${m.slice(0, 3)}) ${m.slice(3, 6)}-${m.slice(6)}`, `${m.slice(0, 3)} ${m.slice(3, 6)} ${m.slice(6)}`].forEach(add);
    const { yyyy, mm, dd } = id.dob;
    const p = (n: number) => String(n).padStart(2, '0');
    [`${p(mm)}/${p(dd)}/${yyyy}`, `${yyyy}-${p(mm)}-${p(dd)}`, `${p(dd)}/${p(mm)}/${yyyy}`].forEach(add);
  }
  const list = [...vals].sort((a, b) => b.length - a.length);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (s?: string) => {
    let out = String(s ?? '');
    for (const v of list) out = out.replace(new RegExp(esc(v), 'gi'), '[hidden]');
    // anything else that looks like an email address
    return out.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email hidden]');
  };
}

function selectorLine(sel: SelectorSet | undefined, r: (s?: string) => string) {
  if (!sel) return '(no selector)';
  const parts = [`css: ${r(sel.css)}`];
  if (sel.alternates?.length) parts.push(`alternates: ${sel.alternates.map(r).join('  |  ')}`);
  if (sel.label) parts.push(`label: "${r(sel.label)}"`);
  if (sel.text) parts.push(`text: "${r(sel.text)}"`);
  if (sel.role) parts.push(`role: ${sel.role}`);
  if (sel.tag) parts.push(`tag: ${sel.tag}${sel.inputType ? `[type=${sel.inputType}]` : ''}`);
  return parts.join('\n      ');
}

function stepFlags(s: Step) {
  return [s.isSubmit && 'submit', s.checkRules && 'check-rules', s.optional && 'optional', s.typeSlowly && 'type-slowly', s.when && `only-if ${s.when.field}=${s.when.equals}`, s.waitAfterMs && `wait-after ${s.waitAfterMs}ms`, s.format && `format ${s.format}`]
    .filter(Boolean)
    .join(', ');
}

export function buildRunReport(batch: Batch, run: RunResult, flow: Flow | undefined, appInfo: { version: string; playwright: string }) {
  const r = redactor(run.identity);
  const L: string[] = [];
  const dur = run.startedAt && run.finishedAt ? `${((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000).toFixed(1)}s` : '-';

  L.push(`=== ${APP_NAME} run report ===`);
  L.push(`app ${appInfo.version} · playwright ${appInfo.playwright} · ${process.platform}`);
  L.push(`batch: ${r(batch.configName)} · ${batch.dryRun ? 'DRY RUN' : 'real submit'} · run ${run.index + 1} of ${batch.total}`);
  L.push(`flow: ${r(batch.flowName)} · site: ${stripQuery(batch.siteUrl)}`);
  L.push(`browser: ${batch.browser ?? 'chromium'} · network: ${batch.network ?? 'direct'}${run.proxy ? ` (exit country ${run.proxy.country ?? '?'})` : ''}`);
  if (run.fingerprint) L.push(`profile: viewport ${run.fingerprint.viewport.width}x${run.fingerprint.viewport.height} · ${run.fingerprint.locale} · ${run.fingerprint.timezoneId}`);
  L.push(`status: ${run.status} · duration ${dur}${run.manual ? ' · taken over manually' : ''}${run.handover ? ` · handed over: ${r(run.handover)}` : ''}`);
  if (run.error) L.push(`error: ${run.failedStep !== undefined ? `step ${run.failedStep + 1}: ` : ''}${r(run.error)}`);
  if (run.note) L.push(`note: ${r(run.note)}`);
  if (run.finalUrl) L.push(`ended on: ${stripQuery(run.finalUrl)}`);

  L.push('', '--- steps ---');
  const steps = flow?.steps ?? [];
  if (!flow) L.push('(the flow was deleted - only the log is shown)');
  else if (Date.parse(flow.updatedAt) > Date.parse(batch.startedAt)) L.push('(note: the flow was edited after this run; steps below are the current version)');
  const byStep = new Map<number, typeof run.log>();
  for (const l of run.log) byStep.set(l.stepIndex, [...(byStep.get(l.stepIndex) ?? []), l]);
  const n = Math.max(steps.length, ...run.log.map((l) => l.stepIndex + 1), 0);
  for (let i = 0; i < n; i++) {
    const s = steps[i];
    const logs = byStep.get(i) ?? [];
    const head = s ? `${s.action}${s.field !== 'none' ? ` → ${s.field}` : ''}${s.action === 'goto' ? ` ${stripQuery(s.url) || '(site URL)'}` : ''}${s.action === 'press' ? ` ${s.key ?? 'Enter'}` : ''}` : logs[0]?.action ?? '?';
    const flags = s ? stepFlags(s) : '';
    const outcome = logs.length ? logs.map((l) => `${l.status}${l.ms ? ` ${l.ms}ms` : ''}${l.message ? ` - ${r(l.message)}` : ''}`).join(' ; ') : 'not reached';
    L.push(`${i === run.failedStep ? '>>' : '  '} #${i + 1} ${head}${flags ? `  [${flags}]` : ''}`);
    if (s && s.action !== 'goto' && s.action !== 'wait') L.push(`      ${selectorLine(s.selector, r)}`);
    L.push(`      result: ${outcome}`);
  }

  if (run.diag) {
    const d = run.diag;
    L.push('', '--- page when the step failed ---');
    L.push(`url: ${d.url} · title: "${r(d.title)}"`);
    if (d.frames.length > 1) d.frames.slice(1).forEach((f, i) => L.push(`frame ${i + 1}: ${f}`));
    const vis = d.fields.filter((f) => f.visible).length;
    L.push(`form controls: ${d.fields.length} (${vis} visible)${d.truncated ? ' - list cut short' : ''}`);
    for (const f of d.fields) {
      const bits = [
        f.tag + (f.type ? `[${f.type}]` : ''),
        f.id && `#${f.id}`,
        f.name && `name=${f.name}`,
        f.placeholder && `placeholder="${f.placeholder}"`,
        f.label && `label="${f.label}"`,
        f.text && `text="${f.text}"`,
        f.role && `role=${f.role}`,
      ].filter(Boolean);
      L.push(`  ${f.visible ? 'V' : '-'}${f.frame ? ` f${f.frame}` : ''}${f.shadow ? ' shadow' : ''}  ${r(bits.join(' '))}`);
    }
    L.push('  (V = visible, - = hidden; values are never included)');
  } else if (run.status === 'failed') {
    L.push('', '(no page snapshot - the run failed before a page opened, or it ran on an older version of the app)');
  }

  L.push('', '(personal data removed: typed values, identity, passwords, proxy details, URL query strings)');
  return L.join('\n');
}
