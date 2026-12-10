// End-to-end self-test: record → map → dry run → real batch with a forced "email exists" retry,
// against a local mock of the signup page. Uses a throwaway data folder.
//   npm run selftest
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMockSite } from './mock-site';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lancaster-helper-selftest-'));
process.env.AUTOREG_DATA = tmp;

const { Recorder } = await import('../src/recorder/recorder');
const { BatchRunner } = await import('../src/runner/runner');
const store = await import('../src/store');

let failures = 0;
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? '  ✔' : '  ✘'} ${msg}`);
  if (!ok) failures++;
};
const quiet = () => {};

const mock = await startMockSite();
const site = store.sites.upsert({ id: 'mock', name: 'Mock staging', url: mock.url });
// the mock ends on a plain welcome page: the result-page rules ("Choose a deposit"…) are tested in 9)
store.rules.saveAll(store.rules.all().map((r) => (r.checkAfter === 'end' ? { ...r, enabled: false } : r)));

// ---------- 1. record, driving the recording browser like a person would ----------
console.log('\n1) Recording');
const rec = new Recorder(quiet);
await rec.start(site, 'Selftest signup');
const p = rec.page!;
await p.waitForSelector('#email');
await p.fill('#email', 'recorded@example.com');
await p.fill('#pw', 'Rec0rded!pw');
await p.fill('#pw2', 'Rec0rded!pw');
await p.fill('#fn', 'Rec');
await p.fill('#mn', 'Q');
await p.fill('#ln', 'Order');
await p.fill('[name=dobMonth]', '04');
await p.fill('[name=dobDay]', '09');
await p.fill('[name=dobYear]', '1990');
await p.fill('#mobile', '4165550000');
await p.fill('#a1', '1 Test St');
await p.fill('#a2', 'Unit 2');
await p.fill('#city', 'Toronto');
await p.selectOption('#prov', 'ON');
await p.fill('#postal', 'M5V 2T6');
await p.selectOption('#jobStatus', 'Employed');
await p.selectOption('#jobIndustry', 'Healthcare');
await p.selectOption('#jobTitle', 'Registered Nurse');
await p.check('#terms');
await p.click('#f button[type=submit]');
await p.waitForURL(/welcome/);
const flow = (await rec.stop())!;
const byField = (f: string) => flow.steps.find((s) => s.field === f);
console.log('   ' + flow.steps.map((s, i) => `${i + 1}.${s.action}${s.field !== 'none' ? `[${s.field}]` : ''}${s.isSubmit ? '[SUBMIT]' : ''}`).join(' '));
for (const f of ['email', 'password', 'confirmPassword', 'firstName', 'middleName', 'lastName', 'dobMonth', 'dobDay', 'dobYear', 'mobile', 'address1', 'address2', 'city', 'province', 'postalCode', 'jobStatus', 'jobIndustry', 'jobTitle'])
  check(!!byField(f), `auto-detected field: ${f}`);
check(byField('jobStatus')?.selector?.css === '#jobStatus', 'job status selector is #jobStatus (hashed classes ignored)');
check(byField('jobTitle')?.when?.equals === 'Employed', 'job title only runs when status = Employed');
check(!!byField('middleName')?.optional && !!byField('address2')?.optional, 'middle name / address 2 marked optional');
check(flow.steps.some((s) => s.action === 'check'), 'terms checkbox recorded');
const submit = flow.steps.find((s) => s.isSubmit);
check(!!submit && submit.selector?.text === 'Create account', 'submit button detected');
mock.registered.length = 0; // the recording itself registered one account

// ---------- 2. dry run ----------
console.log('\n2) Dry run');
const baseCfg = {
  siteId: site.id,
  flowId: flow.id,
  count: 1,
  concurrency: 1,
  headless: true,
  slowMoMs: 0,
  stepTimeoutMs: 8000,
  browserChannel: 'chromium' as const,
  success: { kind: 'urlContains' as const, value: '/welcome', timeoutMs: 8000 },
  data: { ...store.defaultDataSettings(), emailDomain: 'qa.example.com' },
};
const dry = new BatchRunner({ flow, site, rules: store.rules.all(), config: { ...baseCfg, slowMoMs: 0 }, dryRun: true }, quiet);
await dry.start();
const dr = dry.batch.runs[0];
check(dr.status === 'dry-run-ok', `dry run status = ${dr.status}${dr.error ? ` (${dr.error})` : ''}`);
check(dr.log.some((l) => l.status === 'would-submit'), 'dry run stopped before submit');
check(mock.registered.length === 0, 'dry run created no account');

// ---------- 3. real batch with a forced email collision ----------
console.log('\n3) Batch of 6 (2 parallel), statuses Employed+Student, cycle mode, first submit collides');
await fetch(mock.url.replace('/signup', '/__collide-next?n=1'), { method: 'POST' });
const cfg = {
  ...baseCfg,
  count: 6,
  concurrency: 2,
  data: {
    ...baseCfg.data,
    jobStatuses: ['Employed', 'Student'],
    jobIndustries: ['Healthcare', 'Financial Services (Banking & Credit)'],
    jobTitles: ['Registered Nurse', 'Heating & Cooling Technician (HVAC)'],
    comboMode: 'cycle' as const,
  },
};
const batch = new BatchRunner({ flow, site, rules: store.rules.all(), config: cfg, dryRun: false }, quiet);
await batch.start();
const runs = batch.batch.runs;
for (const r of runs) {
  console.log(`   #${r.index + 1} ${r.status.padEnd(8)} ${r.identity?.email}  ${r.identity?.jobStatus} ${r.identity?.jobTitle}  ${r.fingerprint?.key}${r.error ? `  ERR: ${r.error}` : ''}`);
  if (r.status === 'failed' || r.log.some((l) => l.status === 'rule'))
    for (const l of r.log.filter((l) => l.status !== 'ok' || l.message)) console.log(`        step ${l.stepIndex + 1} ${l.status} ${l.message ?? ''}`);
}
check(runs.every((r) => r.status === 'success'), 'all 6 runs succeeded');
check(runs.some((r) => r.log.some((l) => l.status === 'rule')), '"email already exists" rule fired and the run recovered');
check(mock.registered.length === 6, `site registered ${mock.registered.length} accounts`);
check(new Set(mock.registered.map((r) => r.fingerprint)).size === 6, 'site saw 6 distinct browser fingerprints');
const emp = mock.registered.filter((r) => r.jobStatus === 'Employed');
check(emp.length > 0 && emp.every((r) => cfg.data.jobTitles.includes(r.jobTitle) && cfg.data.jobIndustries.includes(r.jobIndustry)), 'employed runs used only the ticked industries/titles');
check(mock.registered.filter((r) => r.jobStatus === 'Student').every((r) => !r.jobTitle), 'student runs skipped industry/title');
check(mock.registered.every((r) => /^\d{2}$/.test(r.dobMonth) && /^\d{4}$/.test(r.dobYear)), 'DOB entered as MM / DD / YYYY');
check(mock.registered.every((r) => r.terms === 'yes'), 'terms checkbox ticked on every run');
{
  const { batchCsv, batchXlsx } = await import('../src/runExport');
  const csv = batchCsv(batch.batch).split('\r\n');
  const head = csv[0];
  check(csv.length === 7 && ['Status', 'Email', 'IP used', 'Fingerprint profile', 'User agent', 'Time zone', 'Duration (s)'].every((h) => head.includes(`"${h}"`)), 'batch CSV: 1 row per iteration with status, data, IP and fingerprint columns');
  const ExcelJS = (await import('exceljs')).default;
  const xb = new ExcelJS.Workbook();
  await xb.xlsx.load((await batchXlsx(batch.batch)) as any);
  const rs = xb.getWorksheet('Runs')!;
  const steps = xb.getWorksheet('Steps')!;
  check(rs.actualRowCount === 7 && steps.actualRowCount > 6 * 10 && !!xb.getWorksheet('Batch'), `batch Excel: Runs (${rs.actualRowCount - 1}), Steps (${steps.actualRowCount - 1}) and Batch sheets`);
  check(String(rs.getRow(2).getCell(COLS_UA(rs)).value ?? '').includes('Mozilla'), 'user agent the site saw is in the export');
}
function COLS_UA(ws: any) {
  let n = 0;
  ws.getRow(1).eachCell((c: any, i: number) => c.value === 'User agent' && (n = i));
  return n;
}

// ---------- 4. user-entered test data: Excel import → run → used/failed → export round-trip ----------
console.log('\n4) Test data from an Excel file');
const ExcelJS = (await import('exceljs')).default;
const ds = await import('../src/dataset');
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Sheet1');
ws.addRow(['E-mail', 'Password', 'First Name', 'Last Name', 'Date of Birth', 'Phone', 'Address', 'City', 'Prov', 'Postal', 'Job Status', 'Industry', 'Title', 'Notes']);
const sheetRows = [
  [{ text: 'alice.sheet@qa.example.com', hyperlink: 'mailto:alice.sheet@qa.example.com' }, 'Alice#Pass123', 'Alice', 'Sheet', new Date(Date.UTC(1990, 3, 9)), 14165550123, '1 King St W', 'Toronto', 'ontario', 'm5h1a1', 'Employed', 'Healthcare', 'registered nurse', 'x'],
  ['bob.sheet@qa.example.com', 'Bob#Pass1234', 'Bob', 'Sheet', '12/31/1985', '(604) 555-0199', '2 Main St', 'Vancouver', 'BC', 'V6B 1A1', 'Student', '', '', ''],
  ['cara.sheet@qa.example.com', 'Cara#Pass1234', 'Cara', 'Sheet', '1979-07-04', '403-555-0142', '3 Bow Trail', 'Calgary', 'AB', 'T2P 1J9', '', '', '', ''], // job status blank → from setup
  ['bad.row@qa.example.com', 'short', 'Bad', 'Row', '13/45/1990', '12345', '4 Nowhere', 'Toronto', 'ON', 'V6B 1A1', 'Retired', 'Healthcare', '', ''], // several errors
];
for (const r of sheetRows) ws.addRow(r);
const imported = await ds.importFile('people.xlsx', Buffer.from(await wb.xlsx.writeBuffer()));
const recs = imported.records;
check(recs.length === 4, `imported ${recs.length} rows`);
check(imported.ignored.includes('Notes') && imported.mapped.length === 13, `columns matched by name (${imported.mapped.length} mapped, ignored: ${imported.ignored.join(', ')})`);
const alice = recs[0];
check(alice.email === 'alice.sheet@qa.example.com', 'hyperlinked email cell read as text');
check(alice.dob === '04/09/1990', `Excel date cell → MM/DD/YYYY (${alice.dob})`);
check(alice.mobile === '4165550123', `phone number cleaned (${alice.mobile})`);
check(alice.province === 'ON' && alice.postalCode === 'M5H 1A1', `province/postal tidied (${alice.province} ${alice.postalCode})`);
check(alice.jobTitle === 'Registered Nurse', 'job title matched to the list ignoring case');
check(recs[2].dob === '07/04/1979', 'YYYY-MM-DD date converted');
const errs = ds.validateRecords(recs);
const badErrs = errs[recs[3].id] ?? {};
check(Object.keys(errs).length === 1, `only the bad row has errors (${Object.keys(errs).length})`);
check(!!badErrs.password && !!badErrs.dob && !!badErrs.mobile && !!badErrs.postalCode && !!badErrs.jobIndustry, `bad row flagged: ${Object.keys(badErrs).join(', ')}`);

const now = new Date().toISOString();
const set = store.datasets.save({ id: 'people', name: 'People sheet', records: recs, createdAt: now, updatedAt: now });
const ready = ds.eligibleRecords(set);
check(ready.length === 3, `3 rows ready to run (bad row skipped)`);

// first submit collides → that row must be marked failed (not silently changed); the others succeed
await fetch(mock.url.replace('/signup', '/__collide-next?n=1'), { method: 'POST' });
mock.registered.length = 0;
const dsCfg = { ...baseCfg, count: 0, concurrency: 1, dataSource: 'dataset' as const, datasetId: set.id, data: { ...baseCfg.data, jobStatuses: ['Unemployed'] } };
const dsBatch = new BatchRunner(
  {
    flow, site, rules: store.rules.all(), config: dsCfg, dryRun: false, records: ready, dataset: { id: set.id, name: set.name },
    onRecordDone: (id, status, error, batchId) => {
      const d = store.datasets.get(set.id)!;
      Object.assign(d.records.find((r) => r.id === id)!, { status, lastError: error, lastBatchId: batchId });
      store.datasets.save(d);
    },
  },
  quiet,
);
await dsBatch.start();
for (const r of dsBatch.batch.runs) console.log(`   #${r.index + 1} ${r.status.padEnd(8)} ${r.identity?.email}  ${r.identity?.jobStatus} ${r.identity?.jobTitle}${r.error ? `  ERR: ${r.error}` : ''}`);
const after = store.datasets.get(set.id)!;
const st = Object.fromEntries(after.records.map((r) => [r.email, r.status]));
check(dsBatch.batch.runs[0].status === 'failed' && /test data/i.test(dsBatch.batch.runs[0].error ?? ''), 'collided row failed with a "fix it in Test data" message (data not replaced)');
check(st['alice.sheet@qa.example.com'] === 'failed' && st['bob.sheet@qa.example.com'] === 'used' && st['cara.sheet@qa.example.com'] === 'used' && st['bad.row@qa.example.com'] === 'new', `row statuses: ${JSON.stringify(st)}`);
const bobReg = mock.registered.find((r) => r.email === 'bob.sheet@qa.example.com');
check(!!bobReg && bobReg.dobMonth === '12' && bobReg.dobDay === '31' && bobReg.dobYear === '1985' && bobReg.mobile === '6045550199' && bobReg.province === 'BC', 'site received the exact values from the sheet');
check(mock.registered.find((r) => r.email === 'cara.sheet@qa.example.com')?.jobStatus === 'Unemployed', 'blank job status → taken from the bot setup');
check(ds.eligibleRecords(after).length === 0 && ds.eligibleRecords(after, 'newAndFailed').length === 1, 'used rows are not offered again; failed row can be retried');

const round = await ds.importFile('export.xlsx', await ds.exportXlsx(after));
check(round.records.length === 4 && round.records.map((r) => r.status).join() === after.records.map((r) => r.status).join(), 'Excel export → import keeps rows and statuses');
check(ds.exportCsv(after).split('\r\n').length === 5, 'CSV export has header + 4 rows');
const pw = ds.suggest('password', { n: 3 });
const ph = ds.suggest('mobile', { province: 'QC', n: 3 });
check(pw.every((p) => p.length >= 12 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p)), `password suggestions are strong (${pw[0]})`);
check(ph.every((p) => /^\d{10}$/.test(p) && ['514', '438', '450', '579', '418', '581', '819', '873'].includes(p.slice(0, 3))), `phone suggestions use the province's area codes (${ph[0]})`);

// ---------- 5. live panel: take over, step back / run / skip / jump, resume, finish by hand ----------
console.log('\n5) Manual control of a running iteration');
{
  const quick = { ...baseCfg, count: 1, pacing: { enabled: false, stepMinMs: 0, stepMaxMs: 0, typeMinMs: 0, typeMaxMs: 0 } };
  const lives: any[] = [];
  const r1 = new BatchRunner({ flow, site, rules: store.rules.all(), config: quick, dryRun: false }, (t, d) => t === 'live' && lives.push(d));
  const run = r1.batch.runs[0];
  const until = async (fn: () => boolean, what: string, ms = 20000) => {
    const end = Date.now() + ms;
    while (!fn()) {
      if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  const done1 = r1.start();
  await until(() => run.status === 'running' && run.log.length >= 2, 'run started');
  r1.control(0, { cmd: 'pause' });
  await until(() => !!run.waiting, 'manual wait');
  const c0 = run.cursor!;
  check(run.mode === 'manual' && c0 > 0 && c0 < flow.steps.length, `take over → manual, waiting at step ${c0 + 1}`);
  r1.control(0, { cmd: 'step' });
  await until(() => !!run.waiting && run.cursor === c0 + 1, 'run one step');
  check(true, 'run step → executed one step, still manual');
  r1.control(0, { cmd: 'back' });
  await until(() => !!run.waiting && run.cursor === c0, 'step back');
  check(true, 'back → cursor moved one step back');
  r1.control(0, { cmd: 'forward' });
  await until(() => !!run.waiting && run.cursor === c0 + 1, 'skip');
  check(run.log.some((l) => l.message === 'skipped by you (manual)'), 'skip → step logged as skipped by you');
  r1.control(0, { cmd: 'jump', to: 0 });
  await until(() => !!run.waiting && run.cursor === 0, 'jump');
  check(true, 'jump → cursor at step 1');
  r1.control(0, { cmd: 'resume' });
  await done1;
  check(run.status === 'success' && !!run.manual, `resume → finished automatically: ${run.status}${run.error ? ` (${run.error})` : ''}`);
  check(lives.some((l) => l.run.mode === 'manual' && l.run.waiting) && lives.at(-1).run.status === 'success', `live updates sent (${lives.length})`);

  const r2 = new BatchRunner({ flow, site, rules: store.rules.all(), config: quick, dryRun: false }, quiet);
  const run2 = r2.batch.runs[0];
  const done2 = r2.start();
  await until(() => run2.status === 'running' && run2.log.length >= 1, 'run 2 started');
  r2.control(0, { cmd: 'pause' });
  await until(() => !!run2.waiting, 'run 2 manual');
  r2.control(0, { cmd: 'finish', result: 'failed' });
  await done2;
  check(run2.status === 'failed' && run2.error === 'Marked as failed by you', 'finish by hand → marked failed');

  // a "Press & Hold" page appears → the run is handed over (visible browser) / fails clearly (background)
  console.log('\n6) Human check appears → hand over');
  await fetch(mock.url.replace('/signup', '/__challenge-next'), { method: 'POST' });
  const uis: any[] = [];
  const visible = { ...quick, headless: false };
  const r3 = new BatchRunner({ flow, site, rules: store.rules.all(), config: visible, dryRun: false }, (t, d) => t === 'ui' && uis.push(d));
  const run3 = r3.batch.runs[0];
  const done3 = r3.start();
  await until(() => !!run3.waiting, 'handover', 30000);
  check(run3.mode === 'manual' && /Press & Hold/.test(run3.handover ?? '') && run3.cursor === 1, `handed over at step ${(run3.cursor ?? 0) + 1}: ${run3.handover}`);
  check(uis.some((u) => u.showLive && u.attention), 'live panel asked to pop up');
  check(!run3.log.some((l) => l.status === 'ok' && l.stepIndex > 0), 'bot did not act on the check page');
  // the person solves it in the browser (here: the mock reloads the real page on click), then resumes
  const page3 = (r3 as any).contexts.values().next().value.pages()[0];
  await page3.click('#px-captcha');
  await page3.waitForSelector('#email');
  r3.control(0, { cmd: 'resume' });
  await done3;
  check(run3.status === 'success' && !run3.handover, `after "Resume auto" the run finished: ${run3.status}${run3.error ? ` (${run3.error})` : ''}`);

  // the check appears inside a frame while a step is already waiting for its element
  await fetch(mock.url.replace('/signup', '/__challenge-frame-next'), { method: 'POST' });
  const r5 = new BatchRunner({ flow, site, rules: store.rules.all(), config: visible, dryRun: false }, quiet);
  const run5 = r5.batch.runs[0];
  const t5 = Date.now();
  const done5 = r5.start();
  await until(() => !!run5.waiting, 'handover during a waiting step', 30000);
  check(run5.mode === 'manual' && !!run5.handover && Date.now() - t5 < baseCfg.stepTimeoutMs + 6000, `check inside a frame, mid-step → handed over in ${((Date.now() - t5) / 1000).toFixed(1)}s (step not left to time out)`);
  const page5 = (r5 as any).contexts.values().next().value.pages()[0];
  await page5.frameLocator('iframe').locator('#hold').click();
  await page5.waitForSelector('#email');
  r5.control(0, { cmd: 'resume' });
  await done5;
  check(run5.status === 'success', `resumed after the frame check → ${run5.status}${run5.error ? ` (${run5.error})` : ''}`);

  await fetch(mock.url.replace('/signup', '/__challenge-next'), { method: 'POST' });
  const r4 =new BatchRunner({ flow, site, rules: store.rules.all(), config: quick, dryRun: false }, quiet);
  await r4.start();
  check(r4.batch.runs[0].status === 'failed' && /needs a person/.test(r4.batch.runs[0].error ?? ''), 'background run fails with a clear "needs a person" message');
}

// ---------- 7. custom dropdowns (not <select>): record → replay with other values ----------
console.log('\n7) Custom dropdowns: read-only box + search box, div combobox, type-to-search box');
{
  const { executeStep } = await import('../src/runner/executor');
  const comboSite = store.sites.upsert({ id: 'combo', name: 'Combo', url: mock.url.replace('/signup', '/combo') });
  const rc = new Recorder(quiet);
  await rc.start(comboSite, 'Combo');
  const cp = rc.page!;
  await cp.waitForSelector('#status');
  await cp.click('#status');
  await cp.fill('#status-search', 'Empl');
  await cp.locator('#status-pop li', { hasText: /^Employed$/ }).click();
  await cp.click('#industry');
  await cp.locator('#ind-list [role=option]', { hasText: 'Construction & Skilled Trades' }).click();
  await cp.click('#title');
  await cp.locator('#title').pressSequentially('Accounts Rec');
  await cp.locator('#title-list li', { hasText: 'Accounts Receivable Specialist' }).click();
  await cp.locator('#title').blur();
  await cp.click('#agree');
  await cp.waitForTimeout(200);
  const cflow = (await rc.stop())!;
  console.log('   ' + cflow.steps.map((s, i) => `${i + 1}.${s.action}${s.field !== 'none' ? `[${s.field}]` : ''}${s.value ? `="${s.value}"` : ''}`).join(' '));
  const picks = cflow.steps.filter((s) => s.action === 'select');
  check(cflow.steps.length === 5 && picks.length === 3, 'each dropdown recorded as ONE select step (no stray open / search / option-click steps)');
  check(cflow.steps[4]?.action === 'check' && cflow.steps[4]?.selector?.css === '#agree', 'button-style checkbox recorded as "check"');
  check(picks.map((s) => s.field).join() === 'jobStatus,jobIndustry,jobTitle', `dropdown fields detected: ${picks.map((s) => s.field).join()}`);

  const { chromium } = await import('playwright');
  const b = await chromium.launch({ headless: true });
  const pg = await b.newPage();
  const identity = { jobStatus: 'Unemployed', jobIndustry: 'Healthcare', jobTitle: 'Registered Nurse' } as any;
  const ctx = { page: pg, identity, siteUrl: comboSite.url, timeoutMs: 6000, dryRun: false };
  await pg.goto(comboSite.url);
  const errs: string[] = [];
  for (const s of cflow.steps.slice(1)) await executeStep(ctx, s).catch((e) => errs.push(e.message));
  const got = await pg.evaluate(() => (window as any).picked);
  check(!errs.length && got.status === 'Unemployed' && got.industry === 'Healthcare' && got.title === 'Registered Nurse', `replay searched + picked the run's values: ${JSON.stringify(got)}${errs.length ? `  ERR: ${errs.join('; ')}` : ''}`);
  // ticking twice (re-fill / an older flow's plain click on it) must leave it ticked
  await executeStep(ctx, cflow.steps[4]);
  await executeStep(ctx, { id: 'c', action: 'click', field: 'none', selector: { css: '#agree', role: 'checkbox' } } as any);
  check((await pg.getAttribute('#agree', 'aria-checked')) === 'true', 'button-style checkbox stays ticked when its step runs again');

  // the report's pattern: native job status, the option click recorded BEFORE the type-to-search box, …
  const { isStrayOptionClick } = await import('../src/runner/runner');
  const rep = [
    { action: 'select', field: 'jobStatus', selector: { css: '#jobStatus' } },
    { action: 'click', field: 'none', selector: { css: 'ul > li:nth-of-type(2)', role: 'option', text: 'Consulting Services' } },
    { action: 'fill', field: 'jobIndustry', selector: { css: '#jobIndustry', role: 'combobox' } },
    { action: 'click', field: 'none', selector: { css: 'ul > li:nth-of-type(5)', role: 'option', text: 'Construction Manager' } },
    { action: 'fill', field: 'jobTitle', selector: { css: '#jobTitle', role: 'combobox' } },
    { action: 'click', field: 'none', selector: { css: '#x', role: 'button', text: 'Next' } },
  ] as any[];
  check(rep.map((_, i) => isStrayOptionClick(rep, i)).join() === 'false,true,false,true,false,false', 'old flows: leftover option clicks next to a dropdown step are skipped');

  // flows recorded before this fix: the search box saved as a plain "fill", then a click on the recorded option
  await pg.goto(comboSite.url);
  const old = [
    { id: 'a', action: 'fill', field: 'jobTitle', selector: { css: '#title' } },
    { id: 'b', action: 'click', field: 'none', selector: { css: '#title-list > li:nth-of-type(1)', role: 'option', text: 'Accounts Receivable Specialist' } },
  ] as any[];
  const errs2: string[] = [];
  for (const s of old) await executeStep(ctx, s).catch((e) => errs2.push(e.message));
  const got2 = await pg.evaluate(() => (window as any).picked);
  check(!errs2.length && got2.title === 'Registered Nurse', `older flow (fill + option click) now picks the option: ${JSON.stringify(got2)}${errs2.length ? `  ERR: ${errs2.join('; ')}` : ''}`);
  await b.close();
}

// ---------- 8. "Service unavailable" (account created anyway) → retry → "already an account" → log in ----------
console.log('\n8) Service unavailable → click again → already an account → log in → "Yes, I\'m fit" → continue');
{
  await fetch(mock.url.replace('/signup', '/__unavailable-next'), { method: 'POST' });
  mock.registered.length = 0;
  const quick = { ...baseCfg, count: 1, pacing: { enabled: false, stepMinMs: 0, stepMaxMs: 0, typeMinMs: 0, typeMaxMs: 0, afterClickMinMs: 300, afterClickMaxMs: 600 } };
  const rules = store.rules.all().map((r) => (r.id === 'service-unavailable' ? { ...r, waitMs: 500 } : r));
  const rb = new BatchRunner({ flow, site, rules, config: quick, dryRun: false }, quiet);
  await rb.start();
  const run = rb.batch.runs[0];
  for (const l of run.log.filter((l) => l.status === 'rule' || l.message)) console.log(`        step ${l.stepIndex + 1} ${l.status} ${l.message ?? ''}`);
  check(run.status === 'success', `run finished: ${run.status}${run.error ? ` (${run.error})` : ''}`);
  check(run.log.some((l) => l.status === 'rule' && /Service unavailable/.test(l.message ?? '')), '"Service unavailable" → clicked Create account again');
  check(run.log.some((l) => l.status === 'rule' && /logging in/.test(l.message ?? '')), '"already an account" after it → logged in instead of a new email');
  check(mock.registered.length === 1 && mock.logins.length === 1 && mock.logins[0] === run.identity?.email, 'logged in with the same email + password (no second account)');
}

// ---------- 9. result page after the last click: Terms → Continue → "Choose a deposit", or an error ----------
console.log('\n9) Result page: "Our Terms" → tick + Continue → "Choose a deposit"; "We couldn\'t verify you" → failed');
{
  const quick = { ...baseCfg, count: 1, pacing: { enabled: false, stepMinMs: 0, stepMaxMs: 0, typeMinMs: 0, typeMaxMs: 0, afterClickMinMs: 200, afterClickMaxMs: 400 } };
  // all default rules on (as in the app), with short waits for the test
  const rules = store.defaultRules().map((r) => (r.checkAfter === 'end' ? { ...r, timeoutMs: 8000 } : r));
  const runWith = async (mode: string) => {
    await fetch(mock.url.replace('/signup', `/__result?mode=${mode}`), { method: 'POST' });
    const rb = new BatchRunner({ flow, site, rules, config: quick, dryRun: false }, quiet);
    await rb.start();
    return rb.batch.runs[0];
  };
  const ok = await runWith('terms');
  for (const l of ok.log.filter((l) => l.status === 'rule')) console.log(`        ${l.message}`);
  check(ok.status === 'success', `terms → deposit: ${ok.status}${ok.error ? ` (${ok.error})` : ''}`);
  check(ok.log.some((l) => /ticking the boxes/.test(l.message ?? '')) && ok.log.some((l) => /run succeeded/.test(l.message ?? '')), 'ticked the Terms boxes, clicked Continue, then saw "Choose a deposit"');
  const bad = await runWith('unverified');
  check(bad.status === 'failed' && /couldn't verify/i.test(bad.error ?? ''), `"We couldn't verify you" → failed (${bad.error})`);
  const other = await runWith('another');
  check(other.status === 'failed' && /another account/i.test(other.error ?? ''), `"We found another account" → failed (${other.error})`);
  const none = await runWith('');
  check(none.status === 'failed' && /didn't show up/.test(none.error ?? ''), `no "Choose a deposit" page → failed (${none.error})`);
  const toast = await runWith('toast');
  check(toast.status === 'failed' && /an account with that email/i.test(toast.error ?? ''), `"We found an account with that email." toast (0.7s, then log-in page) → failed (${toast.error})`);

  // after a "Service unavailable" recovery, with a visible browser: still failed right away, never handed over
  await fetch(mock.url.replace('/signup', '/__unavailable-next'), { method: 'POST' });
  await fetch(mock.url.replace('/signup', '/__result?mode=unverified'), { method: 'POST' });
  const visible = { ...quick, count: 2, headless: false };
  const recRules = rules.map((r) => (r.id === 'service-unavailable' ? { ...r, waitMs: 500 } : r));
  // one more checked step after Create account (like "Verify my identity"), so the text is caught inside the step loop
  const longer = { ...flow, steps: [...flow.steps, { id: 'verify', action: 'wait' as const, field: 'none' as const, value: '3000', checkRules: true }] };
  const rv = new BatchRunner({ flow: longer, site, rules: recRules, config: visible, dryRun: false }, quiet);
  await rv.start();
  const [first, second] = rv.batch.runs;
  check(first.log.some((l) => /logging in/.test(l.message ?? '')), 'first run went through the "Service unavailable" → log in recovery');
  check(first.status === 'failed' && !first.handover && /verify you/i.test(first.error ?? ''), `after the recovery: failed, not paused (${first.status}${first.handover ? ', handed over' : ''})`);
  check(second?.status === 'failed' && /verify you/i.test(second.error ?? ''), `the batch carried on with the next run (${second?.status})`);
  await fetch(mock.url.replace('/signup', '/__result?mode='), { method: 'POST' });
}

// ---------- 10. "Join Now" moved + ignores its first click; mouse moves around "Create account" ----------
console.log('\n10) "Join Now" found by its text, clicked again when the page didn\'t react; mouse moves before "Create account"');
{
  const quick = { ...baseCfg, count: 1, pacing: { enabled: false, stepMinMs: 0, stepMaxMs: 0, typeMinMs: 0, typeMaxMs: 0, afterClickMinMs: 200, afterClickMaxMs: 400 } };
  const joinFlow = {
    ...flow,
    steps: [
      { id: 'j1', action: 'goto' as const, field: 'none' as const, url: '/join-home' },
      // recorded when "Join Now" was the 2nd header button; now that spot is "Log in"
      { id: 'j2', action: 'click' as const, field: 'none' as const, selector: { css: 'header > button:nth-of-type(2)', text: 'Join Now', role: 'button', alternates: [] }, checkRules: true },
      { id: 'j3', action: 'fill' as const, field: 'email' as const, selector: { css: '#join-email', alternates: [] } },
      { id: 'j4', action: 'click' as const, field: 'none' as const, selector: { css: '#ca', text: 'Create account', role: 'button', alternates: [] }, isSubmit: true },
    ],
  };
  const jr = new BatchRunner({ flow: joinFlow, site: { ...site, url: mock.url.replace('/signup', '/join-home') }, rules: [], config: { ...quick, stepTimeoutMs: 5000 }, dryRun: false }, quiet);
  await jr.start();
  const run = jr.batch.runs[0];
  for (const l of run.log.filter((l) => l.status === 'rule')) console.log(`        ${l.message}`);
  const state = (await (await fetch(mock.url.replace('/signup', '/__join-state'))).json()) as { moves: number; joinClicks: number } | null;
  check(!!state, `reached "Create account" (run ${run.status}${run.error ? `: ${run.error}` : ''})`);
  check(state?.joinClicks === 2, `"Join Now" clicked twice, never "Log in" (${state?.joinClicks} clicks)`);
  check(run.log.some((l) => /clicked it again|clicking "Join Now" again/.test(l.message ?? '')), 'the second click is in the run log');
  check((state?.moves ?? 0) >= 20, `mouse moved around "Create account" before the click (${state?.moves} mouse events)`);

  // the email box takes 12s to load after "Join Now" (step timeout 5s): wait longer, don't fail, don't click again
  const slowFlow = { ...joinFlow, steps: [{ ...joinFlow.steps[0], url: '/join-slow?ms=12000' }, { ...joinFlow.steps[1], selector: { css: '#jn', text: 'Join Now', role: 'button', alternates: [] } }, ...joinFlow.steps.slice(2)] };
  const sr = new BatchRunner({ flow: slowFlow, site, rules: [], config: { ...quick, stepTimeoutMs: 5000 }, dryRun: false }, quiet);
  await sr.start();
  const slow = sr.batch.runs[0];
  for (const l of slow.log.filter((l) => l.status === 'rule')) console.log(`        ${l.message}`);
  const slowState = (await (await fetch(mock.url.replace('/signup', '/__join-state'))).json()) as { joinClicks: number } | null;
  check(slowState?.joinClicks === -1 && slow.log.some((l) => /waiting up to/.test(l.message ?? '')) && !slow.log.some((l) => /clicked it again/.test(l.message ?? '')), 'slow email box: waited for it (no second click), filled it, reached "Create account"');

  // a cookie / consent banner covers the page as it loads: close it with its "X", then find "Join Now" in the header
  const joinDone = mock.url.replace('/signup', '/__join-done');
  const joinStateUrl = mock.url.replace('/signup', '/__join-state');
  const resetJoin = () => fetch(joinDone, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const consentFlow = { ...joinFlow, steps: [{ ...joinFlow.steps[0], url: '/join-consent' }, { ...joinFlow.steps[1], selector: { css: '#jn', text: 'Join Now', role: 'button', alternates: [] } }, ...joinFlow.steps.slice(2)] };
  await resetJoin();
  const cr = new BatchRunner({ flow: consentFlow, site, rules: [], config: { ...quick, stepTimeoutMs: 5000 }, dryRun: false }, quiet);
  await cr.start();
  const cRun = cr.batch.runs[0];
  const cState = (await (await fetch(joinStateUrl)).json()) as { consent?: string } | null;
  check(cState?.consent === 'closed', `consent banner closed with its X, then "Join Now" → "Create account" (banner: ${cState?.consent}, run ${cRun.status}${cRun.error ? `: ${cRun.error}` : ''})`);

  // the recording has a click on the banner's "Accept All" - the banner is already closed, so that step is passed over
  const acceptStep = { id: 'jc', action: 'click' as const, field: 'none' as const, selector: { css: '#cb > button:nth-of-type(3)', text: 'Accept All', role: 'button', alternates: [] } };
  await resetJoin();
  const ar = new BatchRunner({ flow: { ...consentFlow, steps: [consentFlow.steps[0], acceptStep, ...consentFlow.steps.slice(1)] }, site, rules: [], config: { ...quick, stepTimeoutMs: 5000 }, dryRun: false }, quiet);
  await ar.start();
  const aRun = ar.batch.runs[0];
  const aState = (await (await fetch(joinStateUrl)).json()) as { consent?: string } | null;
  check(!!aState?.consent && aState.consent !== 'open', `recorded "Accept All" click doesn't break the run (banner: ${aState?.consent}, run ${aRun.status}${aRun.error ? `: ${aRun.error}` : ''})`);

  // "Select a province" pop-up after "Join Now" (only sometimes): Ontario is picked, then the email step goes on;
  // a recorded "Ontario" click is passed over when the pop-up doesn't show
  for (const [gate, withClick] of [['1', false], ['1', true], ['0', true]] as const) {
    const steps = [{ ...joinFlow.steps[0], url: `/join-province?gate=${gate}` }, { ...joinFlow.steps[1], selector: { css: '#jn', text: 'Join Now', role: 'button', alternates: [] } }];
    if (withClick) steps.push({ id: 'jp', action: 'click' as const, field: 'none' as const, selector: { css: 'a[data-p="ON"]', text: 'Ontario', role: 'link', alternates: [] } } as (typeof steps)[number]);
    await resetJoin();
    const pr = new BatchRunner({ flow: { ...joinFlow, steps: [...steps, ...joinFlow.steps.slice(2)] }, site, rules: [], config: { ...quick, stepTimeoutMs: 8000 }, dryRun: false }, quiet);
    await pr.start();
    const pRun = pr.batch.runs[0];
    const pState = (await (await fetch(joinStateUrl)).json()) as { province?: string } | null;
    const want = gate === '1' ? 'ON' : '';
    check(pState?.province === want, `province pop-up ${gate === '1' ? 'shown' : 'not shown'}${withClick ? ', "Ontario" click recorded' : ''}: reached "Create account" (province "${pState?.province}", run ${pRun.status}${pRun.error ? `: ${pRun.error}` : ''})`);
  }

  // live panel: while a step waits (the email box takes 60s), Take over / Mark failed / Stop act at once
  const waitFor = async (ok: () => boolean, ms: number) => {
    for (const until = Date.now() + ms; Date.now() < until; ) {
      if (ok()) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return ok();
  };
  const liveFlow = { ...joinFlow, steps: [{ ...joinFlow.steps[0], url: '/join-slow?ms=60000' }, { ...joinFlow.steps[1], selector: { css: '#jn', text: 'Join Now', role: 'button', alternates: [] } }, ...joinFlow.steps.slice(2)] };
  const lr = new BatchRunner({ flow: liveFlow, site, rules: [], config: { ...quick, stepTimeoutMs: 20000 }, dryRun: false }, quiet);
  const lDone = lr.start();
  const lRun = lr.batch.runs[0];
  await waitFor(() => lRun.cursor === 2 && lRun.status === 'running', 30000); // waiting for the email box
  await new Promise((r) => setTimeout(r, 1500));
  let t = Date.now();
  lr.control(0, { cmd: 'pause' });
  check(await waitFor(() => !!lRun.waiting, 3000), `"Take over" while a step waits: manual and waiting for you within ${Date.now() - t} ms`);
  t = Date.now();
  lr.control(0, { cmd: 'finish', result: 'failed' });
  await lDone;
  check(lRun.status === 'failed' && /marked as failed/i.test(lRun.error ?? '') && Date.now() - t < 5000, `"Mark failed" ends the run as failed (${lRun.status}: ${lRun.error}, ${Date.now() - t} ms)`);

  // "Stop run (failed)" in auto mode, mid-wait
  const lr2 = new BatchRunner({ flow: liveFlow, site, rules: [], config: { ...quick, stepTimeoutMs: 20000 }, dryRun: false }, quiet);
  const l2Done = lr2.start();
  const l2Run = lr2.batch.runs[0];
  await waitFor(() => l2Run.cursor === 2 && l2Run.status === 'running', 30000);
  await new Promise((r) => setTimeout(r, 1500));
  t = Date.now();
  lr2.control(0, { cmd: 'finish', result: 'failed' });
  await l2Done;
  check(l2Run.status === 'failed' && Date.now() - t < 5000, `"Stop run (failed)" in auto mode ends it at once (${l2Run.status}: ${l2Run.error}, ${Date.now() - t} ms)`);

  // "Stop batch" while a step waits → that run counts as failed, the batch as stopped
  const lr3 = new BatchRunner({ flow: liveFlow, site, rules: [], config: { ...quick, stepTimeoutMs: 20000 }, dryRun: false }, quiet);
  const l3Done = lr3.start();
  const l3Run = lr3.batch.runs[0];
  await waitFor(() => l3Run.cursor === 2 && l3Run.status === 'running', 30000);
  await new Promise((r) => setTimeout(r, 1500));
  t = Date.now();
  await lr3.stop();
  await l3Done;
  check(l3Run.status === 'failed' && l3Run.error === 'Stopped by you' && lr3.batch.status === 'stopped' && Date.now() - t < 10000, `"Stop" mid-step: run failed ("${l3Run.error}"), batch ${lr3.batch.status} (${Date.now() - t} ms)`);
}

// ---------- 11. "We've got an issue on our end…" after "Verify my identity" → click it again ----------
console.log('\n11) "We\'ve got an issue on our end so we couldn\'t complete verification" → click "Verify my identity" again');
{
  const quick = { ...baseCfg, count: 1, pacing: { enabled: false, stepMinMs: 0, stepMaxMs: 0, typeMinMs: 0, typeMaxMs: 0, afterClickMinMs: 200, afterClickMaxMs: 400 } };
  const rules = store.defaultRules().map((r) => (r.checkAfter === 'end' ? { ...r, timeoutMs: 12000 } : r.id === 'verification-issue' ? { ...r, waitMs: 500 } : r));
  for (const delay of [600, 4000]) {
    const vflow = {
      ...flow,
      steps: [
        { id: 'v1', action: 'goto' as const, field: 'none' as const, url: `/verify-page?delay=${delay}` },
        { id: 'v2', action: 'click' as const, field: 'none' as const, selector: { css: '#v', text: 'Verify my identity', role: 'button', alternates: [] }, checkRules: true },
      ],
    };
    const vr = new BatchRunner({ flow: vflow, site, rules, config: quick, dryRun: false }, quiet);
    await vr.start();
    const run = vr.batch.runs[0];
    for (const l of run.log.filter((l) => l.status === 'rule')) console.log(`        ${l.message}`);
    check(run.status === 'success' && run.log.some((l) => /issue on our end.*(clicking|again)/i.test(l.message ?? '')), `message after ${delay / 1000}s → clicked again → "Choose a deposit" (${run.status}${run.error ? `: ${run.error}` : ''})`);
  }
}

// ---------- 12. after the last click: "Time for an information update" / "Deposit now with no…" (= succeeded) ----------
console.log('\n12) "Time for an information update" → job again + Continue + "This information is correct"; "Deposit now with no…" → succeeded');
{
  const quick = { ...baseCfg, count: 1, pacing: { enabled: false, stepMinMs: 0, stepMaxMs: 0, typeMinMs: 0, typeMaxMs: 0, afterClickMinMs: 200, afterClickMaxMs: 400 } };
  const rules = store.defaultRules().map((r) => (r.checkAfter === 'end' ? { ...r, timeoutMs: 10000 } : r));
  const runWith = async (mode: string, data = quick.data) => {
    await fetch(mock.url.replace('/signup', `/__result?mode=${mode}`), { method: 'POST' });
    const rb = new BatchRunner({ flow, site, rules, config: { ...quick, data }, dryRun: false }, quiet);
    await rb.start();
    return rb.batch.runs[0];
  };
  for (const status of ['Employed', 'Student']) {
    const r = await runWith('info', { ...quick.data, jobStatuses: [status] });
    const info = (await (await fetch(mock.url.replace('/signup', '/__info'))).json()) as { status: string; industry: string; title: string } | null;
    const id = r.identity!;
    const same = info?.status === id.jobStatus && (status !== 'Employed' || (info?.industry === id.jobIndustry && info?.title === id.jobTitle));
    check(r.status === 'success' && same, `${status}: info update filled with this run's job (${info?.status}${info?.industry ? ` / ${info.industry} / ${info.title}` : ''}) → "Choose a deposit" (${r.status}${r.error ? `: ${r.error}` : ''})`);
  }
  const d = await runWith('depositnow');
  check(d.status === 'success' && !d.log.some((l) => /clicking Continue/.test(l.message ?? '')), `"Deposit now with no…" page → run succeeded right there, no Continue click (${d.status}${d.error ? `: ${d.error}` : ''})`);
  const t0 = Date.now();
  const t = await runWith('terms');
  check(t.status === 'success', `Terms with "Select and agree to all Terms" far down the page → ${t.status} (${((Date.now() - t0) / 1000).toFixed(1)}s for the whole run)`);
  await fetch(mock.url.replace('/signup', '/__result?mode='), { method: 'POST' });
}

mock.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
