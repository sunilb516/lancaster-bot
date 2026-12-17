// End-to-end self-test against a local mock of the sign-up (test/mock-site.ts):
//   email → verification code (one box per digit) → "What are you looking for?" (Find a pet) → first + last name → Create my account.
// Records the flow like a person would, then dry run, real batch, test data, late / non-jumping code boxes and manual control.
// Uses a throwaway data folder; the verification code comes from the mock (a real run reads it from the Temp mail inbox).
//   npm test
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMockSite } from './mock-site';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lancaster-helper-selftest-'));
process.env.AUTOREG_DATA = tmp;

const { Recorder } = await import('../src/recorder/recorder');
const { BatchRunner } = await import('../src/runner/runner');
const store = await import('../src/store');
const otp = await import('../src/otp');

let failures = 0;
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? '  ✔' : '  ✘'} ${msg}`);
  if (!ok) failures++;
};
const quiet = () => {};
const until = async (fn: () => boolean, what: string, ms = 30000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
};

const mock = await startMockSite();
const site = store.sites.upsert({ id: 'mock', name: 'Mock staging', url: mock.url });
// codes come from the mock's "mailbox" instead of a Temp mail inbox
otp.setOtpSource(async (email, since) => mock.codeFor(email, since));
// saved "Temp mail inboxes" (fake, never sent to mail.tm): runs take their email from these
const inbox = (address: string, n: number) =>
  store.tempMails.upsert({ id: `tm-${address}`, address, password: 'x', token: 'x', createdAt: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString() });
for (let n = 1; n <= 14; n++) inbox(`inbox${String(n).padStart(2, '0')}@qa.example.com`, n);
inbox('alice.sheet@qa.example.com', 50);
inbox('bob.sheet@qa.example.com', 51);
const usedAt = (email: string) => store.tempMails.all().find((a) => a.address === email)?.usedAt;
const isInbox = (email: string) => store.tempMails.all().some((a) => a.address === email);

// ---------- 0. edge-case rules: none built in, old defaults removed ----------
console.log('\n0) Edge-case rules');
check(store.rules.all().map((r) => r.id).join() === 'welcome-back,account-on-hold,registration-problem,registration-blocked', 'built-in rules: "Welcome back" → success, "put on hold" → fail, "problem with your registration" / "Registration blocked" → pause');
store.rules.saveAll([
  { id: 'email-exists', name: 'old default', enabled: true, detect: { kind: 'text', value: 'x' }, checkAfter: 'submit', action: 'fail', regenerate: [], maxRetries: 0, timeoutMs: 1000 },
  { id: 'my-own', name: 'my own rule', enabled: true, detect: { kind: 'text', value: 'y' }, checkAfter: 'submit', action: 'fail', regenerate: [], maxRetries: 0, timeoutMs: 1000 },
]);
store.migrateRules();
check(store.rules.all().map((r) => r.id).join() === 'my-own', 'saved old default rules are removed, your own rules are kept (a deleted built-in rule stays deleted)');
store.rules.saveAll(store.defaultRules());
check(
  otp.codeInMail({ subject: 'Your code 2026', html: '<p>Hi</p><p class="otp-code" style="-webkit-user-select:all;user-select:all;font-size:30px;letter-spacing:8px;font-family:Lato,Tahoma,Verdana,sans-serif">RWKXF6</p><p>Valid 10 minutes, ref 123456</p>' }) === 'RWKXF6',
  'code read from the mail\'s <p class="otp-code"> (letters and digits)',
);
check(otp.pickCode('Your code is 482913') === '482913' && otp.pickCode('© 2026 - code 0042 or 123456') === '123456' && otp.pickCode('no code here') === null, 'code picked out of a mail (6 digits preferred, years ignored)');

// ---------- 1. record, driving the recording browser like a person would ----------
console.log('\n1) Recording the four screens');
const rec = new Recorder(quiet);
await rec.start(site, 'Selftest sign-up');
const p = rec.page!;
await p.waitForSelector('#email');
await p.fill('#email', 'recorded@qa.example.com');
await p.click('#f1 button[type=submit]');
await p.waitForSelector('#s2:not(.hide)');
const recCode = mock.codeFor('recorded@qa.example.com', 0)!;
await p.click('.otp input >> nth=0');
await p.keyboard.type(recCode, { delay: 60 }); // jumps from box to box like a person typing
await p.click('#c2');
await p.waitForSelector('#s3:not(.hide)');
await p.click('text=Find a pet');
await p.click('#c3');
await p.waitForSelector('#s4:not(.hide)');
await p.fill('#firstName', 'Rec');
await p.fill('#lastName', 'Order');
await p.click('#c4');
await p.waitForURL(/welcome/);
const flow = (await rec.stop())!;
const byField = (f: string) => flow.steps.filter((s) => s.field === f);
console.log('   ' + flow.steps.map((s, i) => `${i + 1}.${s.action}${s.field !== 'none' ? `[${s.field}]` : ''}${s.isSubmit ? '[SUBMIT]' : ''}`).join(' '));
for (const f of ['email', 'otp', 'firstName', 'lastName']) check(byField(f).length === 1, `auto-detected field: ${f}`);
check(byField('otp')[0]?.value === recCode, `the six code boxes became ONE verification-code step (recorded ${byField('otp')[0]?.value})`);
check(flow.steps.some((s) => s.action === 'click' && /Find a pet/.test(s.selector?.text ?? '')), '"Find a pet" click recorded');
const submits = flow.steps.filter((s) => s.isSubmit);
check(submits.length === 1 && /Create my account/.test(submits[0].selector?.text ?? ''), '"Create my account" is the Submit step (the Continue clicks are not)');
mock.registered.length = 0;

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
  data: { ...store.defaultDataSettings(), emailSource: 'tempmail' as const },
  pacing: { enabled: false, stepMinMs: 0, stepMaxMs: 0, typeMinMs: 0, typeMaxMs: 0 },
};

// ---------- 2. dry run ----------
console.log('\n2) Dry run');
const dry = new BatchRunner({ flow, site, rules: store.rules.all(), config: baseCfg, dryRun: true }, quiet);
await dry.start();
const dr = dry.batch.runs[0];
const dEmail = dr.identity!.email;
check(dr.status === 'dry-run-ok', `dry run status = ${dr.status}${dr.error ? ` (${dr.error})` : ''}`);
check(mock.verified.has(dEmail) && dr.identity?.otp === mock.codeFor(dEmail, 0), `verification code read and accepted (${dr.identity?.otp})`);
check(mock.progress.get(dEmail)?.screen === 4 && mock.progress.get(dEmail)?.lookingFor === 'find', 'went through "Find a pet" to the Account details screen');
check(dr.log.some((l) => l.status === 'would-submit'), 'dry run stopped before "Create my account"');
check(mock.registered.length === 0, 'dry run created no account');
check(dEmail === 'inbox01@qa.example.com', `email taken from the saved Temp mail inboxes, oldest unused first (${dEmail})`);
check(!!usedAt(dEmail), 'successful dry run → its inbox is marked used');

// ---------- 3. real batch ----------
console.log('\n3) Batch of 4 (2 at a time)');
const batch = new BatchRunner({ flow, site, rules: store.rules.all(), config: { ...baseCfg, count: 4, concurrency: 2 }, dryRun: false }, quiet);
await batch.start();
for (const r of batch.batch.runs) console.log(`   #${r.index + 1} ${r.status.padEnd(8)} ${r.identity?.email}  code ${r.identity?.otp}  ${r.identity?.firstName} ${r.identity?.lastName}${r.error ? `  ERR: ${r.error}` : ''}`);
check(batch.batch.runs.every((r) => r.status === 'success'), 'all 4 runs succeeded');
check(batch.batch.runs.every((r) => r.log.some((l) => /Welcome back.*run succeeded/.test(l.message ?? ''))), 'success seen from the short "Welcome back" toast (gone before the next page)');
{
  const emails = batch.batch.runs.map((r) => r.identity!.email);
  check(new Set(emails).size === 4 && emails.every(isInbox) && !emails.includes(dEmail), 'each run took a different unused inbox (not the used one)');
  check(emails.every((e) => !!usedAt(e)), 'all 4 inboxes marked used');
}
check(mock.registered.length === 4 && new Set(mock.registered.map((r) => r.email)).size === 4, `site registered ${mock.registered.length} accounts with different emails`);
check(mock.registered.every((r) => r.lookingFor === 'find'), 'every account chose "Find a pet"');
check(
  batch.batch.runs.every((r) => mock.registered.some((g) => g.email === r.identity!.email && g.firstName === r.identity!.firstName && g.lastName === r.identity!.lastName)),
  'site got each run’s first and last name',
);
{
  const { batchCsv } = await import('../src/runExport');
  const head = batchCsv(batch.batch).split('\r\n')[0];
  check(['Email', 'Verification code', 'First name', 'Last name'].every((h) => head.includes(`"${h}"`)) && !head.includes('Job status') && !head.includes('Date of birth'), 'run export: email, code and names (no old fields)');
}

// ---------- 4. the mail takes a while; boxes that don't jump to the next one ----------
console.log('\n4) Late code, and code boxes that need filling one by one');
mock.setCodeDelay(5000);
const late = new BatchRunner({ flow, site, rules: store.rules.all(), config: baseCfg, dryRun: false }, quiet);
await late.start();
check(late.batch.runs[0].status === 'success', `code that arrives after 5 s is waited for → ${late.batch.runs[0].status}${late.batch.runs[0].error ? ` (${late.batch.runs[0].error})` : ''}`);
mock.setCodeDelay(0);
mock.setAdvance(false);
const still = new BatchRunner({ flow, site, rules: store.rules.all(), config: baseCfg, dryRun: false }, quiet);
await still.start();
check(still.batch.runs[0].status === 'success', `boxes that don't move on by themselves are filled one by one → ${still.batch.runs[0].status}${still.batch.runs[0].error ? ` (${still.batch.runs[0].error})` : ''}`);
mock.setAdvance(true);
{
  // the code never comes: the run fails and its inbox stays unused
  otp.setOtpSource(async () => null);
  const noCode = new BatchRunner({ flow, site, rules: store.rules.all(), config: { ...baseCfg, stepTimeoutMs: 1500 }, dryRun: false }, quiet);
  otp.setOtpWaitForTest(3000);
  await noCode.start();
  otp.setOtpWaitForTest(null);
  const r = noCode.batch.runs[0];
  check(r.status === 'failed' && isInbox(r.identity!.email) && !usedAt(r.identity!.email), `failed run → its inbox (${r.identity!.email}) is NOT marked used`);
  otp.setOtpSource(async (email, since) => mock.codeFor(email, since));
}

// ---------- 4b. the email box: wiped while the page starts up / not there at all ----------
console.log('\n4b) Email box that loses its text, and one that is missing');
{
  mock.setWipeEmail(1);
  const w = new BatchRunner({ flow, site, rules: store.rules.all(), config: baseCfg, dryRun: false }, quiet);
  await w.start();
  mock.setWipeEmail(0);
  const r = w.batch.runs[0];
  check(r.status === 'success' && mock.registered.some((g) => g.email === r.identity!.email), `email box emptied by the page → typed again → ${r.status}${r.error ? ` (${r.error})` : ''}`);

  mock.setEmailMissing(true);
  const emailStep = flow.steps.findIndex((s) => s.field === 'email');
  const m = new BatchRunner({ flow, site, rules: store.rules.all(), config: { ...baseCfg, stepTimeoutMs: 1500 }, dryRun: true, longWaitMs: 1500 }, quiet);
  const run = m.batch.runs[0];
  const done = m.start();
  await until(() => !!run.waiting || run.status === 'failed', 'paused at the missing email box', 60000);
  check(!!run.waiting && run.cursor === emailStep, `email box missing → paused at the email step (step ${(run.cursor ?? -1) + 1}), did not go on to Continue`);
  check(run.log.some((l) => l.stepIndex === emailStep && l.status === 'rule' && /trying again/.test(l.message ?? '')), 'looked for it again before pausing');
  check(!mock.codeFor(run.identity!.email, 0) && !run.log.some((l) => l.stepIndex > emailStep && l.status === 'ok'), 'no later step ran (no code was sent)');
  m.control(0, { cmd: 'finish', result: 'failed' });
  await done;
  mock.setEmailMissing(false);
}

// ---------- 4c. "account put on hold" toast → failed, inbox used up ----------
console.log('\n4c) "Your account has been put on hold" toast');
{
  mock.setOnHold(true);
  const h = new BatchRunner({ flow, site, rules: store.rules.all(), config: baseCfg, dryRun: false }, quiet);
  await h.start();
  mock.setOnHold(false);
  const r = h.batch.runs[0];
  check(r.status === 'failed' && /put on hold/.test(r.error ?? ''), `short "put on hold" toast → run failed (${r.error})`);
  check(!mock.registered.some((g) => g.email === r.identity!.email), 'no account was created after it');
  check(!!usedAt(r.identity!.email), 'its Temp mail inbox is marked used (the only failure that does that)');
}

console.log('\n4e) "Problem with your registration" toast → pause; "Switch email" → goes on with another inbox');
{
  const pr = new BatchRunner({ flow, site, rules: store.rules.all(), config: baseCfg, dryRun: false }, quiet);
  const run = pr.batch.runs[0];
  const pDone = pr.start();
  await until(() => !!run.identity?.email && run.status === 'running', 'run started');
  const first = run.identity!.email;
  mock.setProblemEmail(first);
  await until(() => !!run.waiting || run.status !== 'running', 'paused by the toast', 90000);
  check(run.status === 'running' && run.mode === 'manual' && /problem with your registration/i.test(run.handover ?? ''), `short "problem with your registration" toast → run paused for you (${run.handover ?? run.error})`);
  await new Promise((r) => setTimeout(r, 2500));
  check(run.status === 'running' && !!run.waiting, 'still waiting for you (not failed, not going on)');
  const sw = await pr.switchEmail(0, { burnOld: true });
  const emailStep = flow.steps.findIndex((s) => s.field === 'email' && s.action === 'fill');
  await until(() => run.cursor === emailStep, 'cursor at the email step');
  check(sw.email !== first && run.identity!.email === sw.email && isInbox(sw.email), `switched to another unused inbox (${first} → ${sw.email})`);
  check(!!usedAt(first), 'the old address is marked used (burnt)');
  check(/Email switched to/.test(run.handover ?? '') && run.cursor === emailStep, `paused at the email step (step ${emailStep + 1})`);
  pr.control(0, { cmd: 'resume' });
  await pDone;
  mock.setProblemEmail('');
  check(run.status === 'success' && mock.registered.some((g) => g.email === sw.email.toLowerCase()), `resume → the run finished with the new email: ${run.status}${run.error ? ` (${run.error})` : ''}`);
  check(!!usedAt(sw.email), "the new inbox is marked used by the run's success");
}

console.log('\n4d) Breeder runs (Breeders tab): after "Welcome back", open the breeder profile');
{
  // Guerrilla Mail strips the otp-code class: the code is still found (the breeder run's inboxes were Guerrilla)
  const gHtml = '<p style="font-size:13px">Your verification code</p>\n<p style="font-size:30px;letter-spacing:8px">MCCJUZ</p><p>Do not share this code.</p>';
  check(otp.codeInMail({ subject: 'Your code is MCCJUZ', text: '', html: gHtml }) === 'MCCJUZ' && otp.codeInMail({ subject: 'Hi', text: '', html: gHtml }) === 'MCCJUZ' && otp.codeInMail({ subject: 'Your code is 3BXJZP', html: '<div>x</div>' }) === '3BXJZP', 'a code mail without the otp-code class (Guerrilla Mail) → code still read');
  check(otp.codeInMail({ subject: 'Welcome', text: 'Your code is ready. Use the code below.', html: '' }) === null, 'no code read from ordinary words');
  const origin = new URL(mock.url).origin;
  const picked = [
    { id: 11, name: 'Amos', url: `${origin}/breeder/amos` },
    { id: 12, name: 'Eli', url: 'http://127.0.0.1:1/nobody-here' }, // can't be opened
    { id: 13, name: 'Sunny', url: `${origin}/breeder/sunny` },
    { id: 14, name: 'Quiet', url: `${origin}/breeder/quiet` }, // no "Call" button
  ];
  const madeBefore = mock.registered.length;
  const done: { id: number; email?: string; at: number }[] = [];
  const t0 = Date.now();
  const br = new BatchRunner(
    { flow, site, rules: store.rules.all(), config: { ...baseCfg, count: 99 }, dryRun: false, breeders: picked, onBreederDone: (b, _id, email) => done.push({ id: b.id, email, at: Date.now() }) },
    quiet,
  );
  check(br.batch.total === 4 && br.batch.runs.every((r, k) => r.breeder?.id === picked[k].id), 'one run per picked breeder (not the setup\'s count)');
  await br.start();
  const [a, e, s, q] = br.batch.runs;
  for (const r of br.batch.runs) console.log(`   #${r.index + 1} ${r.breeder?.name.padEnd(6)} ${r.status}${r.error ? `  ERR: ${r.error}` : ''}`);  const hits = mock.profileHits.filter((h) => h.at >= t0).map((h) => h.slug);
  check(a.status === 'success' && s.status === 'success' && hits.join() === 'amos,amos,sunny,sunny,quiet', `each profile looked at before signing up, and opened again after (${hits.join(', ')})`);
  check(q.status === 'success' && q.breederPhone?.phone === null && !q.identity && q.log.some((l) => /no "Call" button.*sign-up skipped/.test(l.message ?? '')), 'no "Call" button → done without signing up, no email taken');
  check(mock.registered.length - madeBefore === 2, `only the breeders with a "Call" button got an account (${mock.registered.length - madeBefore})`);
  check(a.breederPhone?.phone === '7175550123' || /717/.test(a.breederPhone?.phone ?? ''), `the number read from the "Call" pop-up after signing up (${a.breederPhone?.phone})`);
  check(a.log.some((l) => /Welcome back.*run succeeded/.test(l.message ?? '')) && a.log.some((l) => /opened Amos's profile and stayed 3 s/.test(l.message ?? '')), 'after "Welcome back" → profile opened, stayed 3 s');
  const hitA = mock.profileHits.find((h) => h.slug === 'amos' && h.at >= t0)!;
  check(new Date(a.finishedAt!).getTime() - hitA.at >= 2900, 'the run ends only after the 3 s on the profile');
  check(e.status === 'failed' && /Couldn't open Eli's profile/.test(e.error ?? '') && !e.breederVisitedAt && !isInbox(e.identity!.email), `a profile that doesn't load → run failed before signing up, no email taken (${e.error})`);
  check(done.map((d) => d.id).join() === '11,13,14' && !!done[0].email && !!done[1].email && !done[2].email, 'the breeders whose profile was looked at count as done (the one without "Call" with no email)');
  check(!!usedAt(a.identity!.email) && !!usedAt(s.identity!.email) && a.identity!.email !== s.identity!.email, "the successful breeder runs' inboxes are used");

  // "Take over" while on the profile: the run must wait for you, not finish and close
  const tk = new BatchRunner({ flow, site, rules: store.rules.all(), config: baseCfg, dryRun: false, breeders: [{ id: 21, name: 'Owen', url: `${origin}/breeder/owen` }] }, quiet);
  const tr = tk.batch.runs[0];
  const tDone = tk.start();
  await until(() => !!tr.breederVisitedAt, 'profile opened', 120000);
  tk.control(0, { cmd: 'pause' });
  await until(() => !!tr.waiting, 'waiting for you on the profile');
  await new Promise((r) => setTimeout(r, 4500));
  check(tr.status === 'running' && !!tr.waiting, `taken over on the profile → still open and waiting after 4.5 s (${tr.status})`);
  tk.control(0, { cmd: 'finish', result: 'success' });
  await tDone;
  check(tr.status === 'success' && tr.log.some((l) => /taken over on Owen's profile/.test(l.message ?? '')), `then "Mark done" → ${tr.status}`);
}

// ---------- 4f. Outlook accounts as the run's email ----------
console.log('\n4f) Outlook accounts');
{
  // fake accounts (never sent to Microsoft): the code still comes from the mock
  const ol = (address: string, n: number, status: 'new' | 'ready') =>
    store.outlookAccounts.upsert({ id: `ol-${n}`, address, secret: '', status, createdAt: new Date(Date.UTC(2026, 0, 2, 0, n)).toISOString() });
  ol('not.signed.in@outlook.test', 1, 'new');
  ol('first.ready@outlook.test', 2, 'ready');
  const olCfg = { ...baseCfg, data: { ...store.defaultDataSettings(), emailSource: 'outlook' as const } };
  const o1 = new BatchRunner({ flow, site, rules: store.rules.all(), config: olCfg, dryRun: true }, quiet);
  await o1.start();
  const r1 = o1.batch.runs[0];
  check(r1.status === 'dry-run-ok' && r1.identity?.email === 'first.ready@outlook.test', `"My Outlook accounts" → the oldest signed-in account, not the one still to sign in (${r1.identity?.email}, ${r1.status}${r1.error ? `: ${r1.error}` : ''})`);
  check(!!store.outlookAccounts.get('ol-2')?.usedAt && !store.outlookAccounts.get('ol-1')?.usedAt, 'successful run → that Outlook account is marked used');
  const o2 = new BatchRunner({ flow, site, rules: store.rules.all(), config: olCfg, dryRun: true }, quiet);
  await o2.start();
  const r2 = o2.batch.runs[0];
  check(r2.status === 'failed' && /No unused, signed-in Outlook account/.test(r2.error ?? ''), `none left → the run stops with a clear message (${r2.error})`);
  const { findMailbox } = await import('../src/mailboxes');
  check(findMailbox('FIRST.READY@outlook.test')?.kind === 'outlook' && findMailbox('inbox01@qa.example.com')?.kind === 'tempmail', 'an address is found as an Outlook account or a Temp mail inbox');
  const { validateRecord } = await import('../src/dataset');
  const bad = (email: string) => validateRecord({ id: 'x', email, firstName: 'A', lastName: 'B', status: 'new' } as never).email ?? '';
  check(/not signed in/i.test(bad('not.signed.in@outlook.test')) && /already used/i.test(bad('first.ready@outlook.test')), 'test data: an Outlook account not signed in, or used, is flagged');
  const { addMany, owaTime } = await import('../src/outlook');
  const now = new Date(2026, 11, 11, 15, 30); // Fri 11 Dec 2026, 3:30 PM (this PC's time)
  const at = (s: string) => new Date(owaTime(s, now));
  check(
    at('Fri 12/11/2026 10:42 AM').getHours() === 10 && at('10:42 AM').getDate() === 11 && at('3:05 PM').getHours() === 15 &&
      at('Mon 3:12 PM').getDate() === 7 && at('Fri 4:00 PM').getDate() === 4 && at('12/1/2026').getDate() === 1,
    "Outlook's mail times are read (full date, today's time, a weekday of this week or last)",
  );
  if (process.platform === 'win32') {
    const added = await addMany('email,password\njane.qa@outlook.test  Pass word 1\nbob.qa@hotmail.test:Secret123\nnot an account');
    check(added.added.join() === 'jane.qa@outlook.test,bob.qa@hotmail.test' && added.skipped.length === 1, `pasted "email password" lines are read (${added.added.length} added, ${added.skipped.length} skipped)`);
    const saved = store.outlookAccounts.all().find((a) => a.address === 'jane.qa@outlook.test');
    check(!!saved?.secret && !saved.secret.includes('Pass word 1') && saved.status === 'new', 'the password is saved encrypted, and the account waits to be signed in');
    const { unprotect } = await import('../src/secret');
    check(JSON.parse(await unprotect(saved!.secret)).password === 'Pass word 1', 'the saved password decrypts back (for filling in Microsoft\'s sign-in)');
  }
}

// ---------- 5. test data: email + names → run → used ----------
console.log('\n5) Test data');
const ds = await import('../src/dataset');
check(ds.COLUMNS.map((c) => c.key).join() === 'email,firstName,lastName', 'test-data columns: Email, First name, Last name');
{
  const nm = await import('../src/names');
  const got = nm.uniqueNames(2000, ['Amber Carter']);
  const keys = new Set(got.map((p) => `${p.firstName} ${p.lastName}`.toLowerCase()));
  check(nm.FIRST_NAMES.length > 3000 && nm.LAST_NAMES.length > 800 && got.length === 2000 && keys.size === 2000 && !keys.has('amber carter'), `name pool: ${nm.FIRST_NAMES.length} first × ${nm.LAST_NAMES.length} last names; 2000 asked → all different`);
}
const ExcelJS = (await import('exceljs')).default;
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet('Sheet1');
ws.addRow(['E-mail', 'First Name', 'Surname', 'Notes']);
ws.addRow([{ text: 'alice.sheet@qa.example.com', hyperlink: 'mailto:alice.sheet@qa.example.com' }, 'Alice', 'Sheet', 'x']);
ws.addRow(['bob.sheet@qa.example.com', 'Bob', 'Sheet', '']);
ws.addRow(['not-an-email', 'Bad', '', '']);
const imported = await ds.importFile('people.xlsx', Buffer.from(await wb.xlsx.writeBuffer()));
check(imported.records.length === 3 && imported.mapped.length === 3 && imported.ignored.includes('Notes'), `imported ${imported.records.length} rows, ${imported.mapped.length} columns matched by name`);
const errs = ds.validateRecords(imported.records);
check(Object.keys(errs).length === 1 && !!errs[imported.records[2].id]?.email && !!errs[imported.records[2].id]?.lastName, 'bad row flagged (email, missing last name)');
{
  const row = (email: string) => ds.validateRecord(ds.normalizeRecord({ email, firstName: 'A', lastName: 'B' })).email ?? '';
  check(/not one of your temp mail/i.test(row('someone@qa.example.com')), 'test data: an address that is no Temp mail inbox is flagged');
  check(/already used/i.test(row(dEmail)), 'test data: a used Temp mail inbox is flagged');
}
const now = new Date().toISOString();
const set = store.datasets.save({ id: 'people', name: 'People sheet', records: imported.records, createdAt: now, updatedAt: now });
const ready = ds.eligibleRecords(set);
mock.registered.length = 0;
const dsBatch = new BatchRunner(
  {
    flow, site, rules: store.rules.all(), config: { ...baseCfg, count: 0, dataSource: 'dataset' as const, datasetId: set.id }, dryRun: false, records: ready, dataset: { id: set.id, name: set.name },
    onRecordDone: (id, status, error, batchId) => {
      const d = store.datasets.get(set.id)!;
      Object.assign(d.records.find((r) => r.id === id)!, { status, lastError: error, lastBatchId: batchId });
      store.datasets.save(d);
    },
  },
  quiet,
);
await dsBatch.start();
const after = store.datasets.get(set.id)!;
check(dsBatch.batch.runs.length === 2 && dsBatch.batch.runs.every((r) => r.status === 'success'), `2 valid rows ran (${dsBatch.batch.runs.map((r) => r.status).join(', ')})`);
check(mock.registered.some((r) => r.email === 'alice.sheet@qa.example.com' && r.firstName === 'Alice' && r.lastName === 'Sheet'), 'site got the exact email and names from the sheet');
check(after.records.filter((r) => r.status === 'used').length === 2 && after.records[2].status === 'new', 'rows marked used; the bad row was skipped');
check(!!usedAt('alice.sheet@qa.example.com') && !!usedAt('bob.sheet@qa.example.com'), "the rows' Temp mail inboxes marked used too");
check(!ds.validateRecords(after.records)[after.records[0].id], 'a used row keeps no error for its used inbox');
const round = await ds.importFile('export.xlsx', await ds.exportXlsx(after));
check(round.records.length === 3 && round.records.map((r) => r.status).join() === after.records.map((r) => r.status).join(), 'Excel export → import keeps rows and statuses');

// ---------- 6. live panel: take over, step back / run / skip / jump, resume, finish by hand ----------
console.log('\n6) Manual control of a running iteration');
{
  const lives: any[] = [];
  const r1 = new BatchRunner({ flow, site, rules: store.rules.all(), config: baseCfg, dryRun: false }, (t, d) => t === 'live' && lives.push(d));
  const run = r1.batch.runs[0];
  const done1 = r1.start();
  await until(() => run.status === 'running' && run.log.length >= 2, 'run started');
  r1.control(0, { cmd: 'pause' });
  await until(() => !!run.waiting, 'manual wait');
  const c0 = run.cursor!;
  check(run.mode === 'manual' && c0 > 0 && c0 < flow.steps.length, `take over → manual, waiting at step ${c0 + 1}`);
  r1.control(0, { cmd: 'jump', to: 0 });
  await until(() => !!run.waiting && run.cursor === 0, 'jump');
  check(true, 'jump → cursor at step 1');
  r1.control(0, { cmd: 'resume' });
  await done1;
  check(run.status === 'success' && !!run.manual, `resume → finished automatically: ${run.status}${run.error ? ` (${run.error})` : ''}`);
  check(lives.some((l) => l.run.mode === 'manual' && l.run.waiting), `live updates sent (${lives.length})`);

  const r2 = new BatchRunner({ flow, site, rules: store.rules.all(), config: baseCfg, dryRun: false }, quiet);
  const run2 = r2.batch.runs[0];
  const done2 = r2.start();
  await until(() => run2.status === 'running' && run2.log.length >= 1, 'run 2 started');
  r2.control(0, { cmd: 'pause' });
  await until(() => !!run2.waiting, 'run 2 manual');
  r2.control(0, { cmd: 'finish', result: 'failed' });
  await done2;
  check(run2.status === 'failed' && run2.error === 'Marked as failed by you', 'finish by hand → marked failed');
  check(!usedAt(run2.identity!.email) && !!usedAt(run.identity!.email), 'inbox of the failed run stays unused; the successful one is used');
}

// ---------- 7. Airbreed portal: sign in, Lancaster breeders, expired login ----------
console.log('\n7) Airbreed portal (mock)');
{
  const { startMockAirbreed } = await import('./mock-airbreed');
  const portal = await startMockAirbreed();
  process.env.AIRBREED_APP_URL = portal.url;
  const ab = await import('../src/airbreed');
  check(!(await ab.status()).signedIn, 'not signed in at first');
  const wrong = await ab.login(portal.email, 'nope').then(() => '', (e: Error) => e.message);
  check(/wrong email or password/i.test(wrong), `wrong password → "${wrong}"`);
  const st = await ab.login(portal.email, portal.password);
  check(st.signedIn && st.user?.email === portal.email, 'signs in through the NextAuth credentials flow (csrf → callback → session)');
  const data = await ab.newBreeders();
  const q = portal.queries.at(-1)!;
  check(q.source === 'lancaster', 'asks for Lancaster Puppies breeders (source=lancaster) by default');
  check(data.breeders.length === 4 && data.breeders.every((b: any) => b.lancaster_profile_url) && data.days.length === 30, `got ${data.breeders.length} breeders with their listings and the 30-day list`);
  const saved = fs.readFileSync(path.join(tmp, 'airbreed.bin'), 'utf8');
  check(!saved.includes(portal.password) && !/tok[a-z0-9]+/.test(Buffer.from(saved, 'base64').toString('latin1')), 'session saved encrypted (DPAPI); the password is never saved');
  await ab.newBreeders({ date: data.days[3].day, source: 'all' });
  check(portal.queries.at(-1)!.date === data.days[3].day && portal.queries.at(-1)!.source === 'all', 'another day / source is asked for as chosen');
  const amos = data.breeders.find((b: any) => b.id === 101);
  const det = await ab.breederListings(101, amos.display_name);
  const first = det.find((d) => d.source_id === amos.samples[0].source_id);
  check(det.length === amos.samples.length && !!first?.sex && !!first?.birthdate && first?.vaccinated === true, `puppy details for the hover card: ${det.length} listings with sex, birthdate, vaccinated...`);
  check(det.every((d) => !d.source_id.startsWith('dj')), "another breeder with a matching name isn't mixed in");
  const before = portal.queries.length;
  await ab.breederListings(101, amos.display_name);
  check(portal.queries.length === before, 'details are cached (no second portal call)');
  portal.expireAll();
  const exp = await ab.newBreeders().then(() => '', (e: Error) => e.message);
  check(/login expired/i.test(exp) && !(await ab.status()).signedIn && !fs.existsSync(path.join(tmp, 'airbreed.bin')), 'expired login → "sign in again", saved session removed');
  portal.close();
}

mock.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
