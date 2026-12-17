import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIELD_TYPES, LEGACY_FIELD_TYPES, INDUSTRY_TITLES, JOB_INDUSTRIES, JOB_STATUSES, JOB_TITLES, PROVINCES } from './catalog';
import { Recorder } from './recorder/recorder';
import { FINGERPRINT_POOL_SIZE } from './runner/fingerprint';
import { generateIdentity, jobCombos } from './runner/identity';
import { BatchRunner } from './runner/runner';
import { describeProxy, hitRotateUrl, isPerRequestRotation, parseProxyList, pickProxy, testProxy, withSession } from './proxy';
import { batches, breederVisits, configs, DATA_DIR, datasets, defaultDataSettings, defaultProxySettings, defaultRules, flows, newId, proxyStore, rules, SHOTS_DIR, sites, tempMails, usedFingerprints, variants } from './store';
import * as tm from './tempmail';
import * as ol from './outlook';
import { findMailbox, unusedForPickers } from './mailboxes';
import { thumb } from './thumbs';
import { uniqueNames } from './names';
import * as airbreed from './airbreed';
import { batchCsv, batchXlsx } from './runExport';
import { COLUMNS, datasetSummary, eligibleRecords, exportCsv, exportXlsx, importFile, normalizeRecord, suggest, syncUsedRows, validateRecord, validateRecords } from './dataset';
import type { BreederTarget, Dataset, Flow, NetworkMode, ProxySettings, RunCommand, RunConfig, Site, TestRecord, VariantDef } from './types';
import { browserAvailability, BROWSERS, isBrowserChoice, playwrightVersion } from './browser';
import { buildRunReport } from './report';
import { clearAllData, exportBackup, importBackup, readBackup } from './backup';
import { localSettings, saveExport, setExportFolder, showInFolder } from './exportFolder';
import { allowedBrowser, buildingId, buildLog, buildSupport, defaultBrowser, makeProfile, revealFile, seedVariant, startBuild, VARIANT } from './variant';

const PORT = Number(process.env.PORT ?? 4400);
const PUBLIC_DIR = process.env.AUTOREG_PUBLIC ?? fileURLToPath(new URL('../public', import.meta.url));
const APP_VERSION = process.env.AUTOREG_VERSION || process.env.npm_package_version || '?';

// a locked variant: its sites and flows come from the variant file
if (VARIANT) seedVariant(VARIANT);
// no sample test-data set any more: its made-up emails can't receive the verification code
// (rows need Temp mail inboxes - "Add Temp mail inboxes" on the Test data screen)
void seedSampleDataset;
closeOrphanBatches();

/**
 * A batch saved as "Running" that nothing runs any more (the app was closed or crashed mid-batch) would show
 * "Running" for ever, and its Stop button would have nothing to stop. Mark it stopped.
 */
function closeOrphanBatches(keep?: (id: string) => boolean) {
  for (const s of batches.list()) {
    if (s.status !== 'running' || keep?.(s.id)) continue;
    const b = batches.get(s.id);
    if (!b) continue;
    for (const r of b.runs)
      if (r.status === 'running' || r.status === 'pending')
        Object.assign(r, { status: 'stopped', error: r.error ?? 'Not finished - the app was closed or the batch stopped' });
    Object.assign(b, { status: 'stopped', paused: false, finishedAt: b.finishedAt ?? new Date().toISOString() });
    batches.save(b);
  }
}

/**
 * First start (no test-data sets yet): a "Sample test data" set with made-up accounts, so a new user can run
 * the bot straight away. Created once - deleting it doesn't bring it back.
 */
function seedSampleDataset(rows = 20) {
  const marker = path.join(DATA_DIR, 'sample-data-seeded');
  if (fs.existsSync(marker)) return;
  fs.writeFileSync(marker, new Date().toISOString());
  if (datasets.all().length) return;
  const d = defaultDataSettings();
  const industries = Object.keys(INDUSTRY_TITLES);
  const any = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  const pad = (n: number) => String(n).padStart(2, '0');
  const records: TestRecord[] = Array.from({ length: rows }, (_, i) => {
    const id = generateIdentity(d, i);
    const industry = any(industries);
    return {
      id: newId(),
      email: id.email,
      password: id.password,
      firstName: id.firstName,
      middleName: id.middleName,
      lastName: id.lastName,
      dob: `${pad(id.dob.mm)}/${pad(id.dob.dd)}/${id.dob.yyyy}`,
      mobile: id.mobile,
      address1: id.address1,
      address2: id.address2,
      city: id.city,
      province: id.province.code,
      postalCode: id.postalCode,
      jobStatus: 'Employed',
      jobIndustry: industry,
      jobTitle: any(INDUSTRY_TITLES[industry]),
      status: 'new',
    };
  });
  const now = new Date().toISOString();
  datasets.save({ id: newId(), name: 'Sample test data', records: records.map(normalizeRecord), createdAt: now, updatedAt: now });
}

// ---------- live events (Server-Sent Events) ----------
const clients = new Set<Response>();
const emit = (type: string, data: unknown) => {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(msg);
};

const recorder = new Recorder(emit);
const active = new Map<string, BatchRunner>();

const app = express();
app.use(express.json({ limit: '40mb' })); // Excel imports arrive base64-encoded
app.use(express.static(PUBLIC_DIR));
app.use('/shots', express.static(SHOTS_DIR));

type Handler = (req: Request, res: Response) => unknown | Promise<unknown>;
const h = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve(fn(req, res))
    .then((out) => {
      if (!res.headersSent) res.json(out ?? { ok: true });
    })
    .catch(next);
};
const bad = (msg: string) => Object.assign(new Error(msg), { status: 400 });
const param = (req: Request, k: string) => String(req.params[k]);

// a locked variant can only test: no new / changed sites, no recording, no flow edits, no building variants
const LOCKED_ROUTES: [string, RegExp][] = [
  ['POST', /^\/api\/sites\/?$/],
  ['DELETE', /^\/api\/sites\//],
  ['PUT', /^\/api\/flows\//],
  ['POST', /^\/api\/flows\/[^/]+\/duplicate$/],
  ['POST', /^\/api\/flows\/import$/],
  ['DELETE', /^\/api\/flows\//],
  ['POST', /^\/api\/record\/start$/],
  ['*', /^\/api\/variants/],
];
if (VARIANT) {
  const { name } = VARIANT;
  app.use((req, res, next) => {
    if (LOCKED_ROUTES.some(([m, re]) => (m === '*' || m === req.method) && re.test(req.path)))
      return void res.status(403).json({ error: `This isn't available in ${name}` });
    next();
  });
}

app.get('/api/events', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  res.write(': connected\n\n');
  clients.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(res);
  });
});

app.get('/api/catalog', h(() => ({
  fieldTypes: FIELD_TYPES,
  legacyFieldTypes: LEGACY_FIELD_TYPES,
  jobStatuses: JOB_STATUSES,
  jobIndustries: JOB_INDUSTRIES,
  jobTitles: JOB_TITLES,
  industryTitles: INDUSTRY_TITLES,
  provinces: PROVINCES.map(({ code, name }) => ({ code, name })),
  defaultData: defaultDataSettings(),
  fingerprintPoolSize: FINGERPRINT_POOL_SIZE,
  fingerprintsUsed: usedFingerprints.load().size,
  browsers: browserList(),
  allBrowsers: BROWSERS.map(({ value, label }) => ({ value, label })),
  version: APP_VERSION,
  // set in a locked variant: the UI hides adding sites, recording and editing flows
  variant: VARIANT ? { name: VARIANT.name, builtAt: VARIANT.builtAt, browsers: VARIANT.browsers } : null,
})));

// ---------- browsers ----------
function browserList() {
  const avail = browserAvailability();
  const list = BROWSERS.map((b) => ({ ...b, available: avail[b.value].ok, path: avail[b.value].path }));
  // a variant offers only its own browsers, its default first
  return VARIANT ? VARIANT.browsers.map((v) => list.find((b) => b.value === v)!).filter(Boolean) : list;
}
app.get('/api/browsers', h(() => browserList()));
const browserNotAllowed = () => bad(`${VARIANT?.name ?? 'This app'} can only use: ${VARIANT?.browsers.map((b) => BROWSERS.find((x) => x.value === b)?.label ?? b).join(', ')}`);
const pickBrowser = (v: unknown) => {
  if (v === undefined || v === null || v === '') return undefined;
  if (!isBrowserChoice(v)) throw bad(`Unknown browser "${String(v)}"`);
  if (!allowedBrowser(v)) throw browserNotAllowed();
  return v;
};

// ---------- sites ----------
const validUrl = (u: string) => {
  try {
    const x = new URL(u);
    if (!/^https?:$/.test(x.protocol)) throw 0;
    return x.toString();
  } catch {
    throw bad('Site URL must be a full http(s) URL, e.g. https://staging.example.com/signup');
  }
};
app.get('/api/sites', h(() => sites.all()));
app.post('/api/sites', h((req) => {
  const { id, name, url } = req.body as Partial<Site>;
  if (!name?.trim()) throw bad('Site name is required');
  return sites.upsert({ id: id || newId(), name: name.trim(), url: validUrl(url ?? '') });
}));
app.delete('/api/sites/:id', h((req) => sites.remove(param(req, 'id'))));

// ---------- flows ----------
app.get('/api/flows', h(() => flows.all().map(({ steps, ...f }) => ({ ...f, stepCount: steps.length }))));
app.get('/api/flows/:id', h((req) => flows.get(param(req, 'id')) ?? Promise.reject(bad('Flow not found'))));
app.put('/api/flows/:id', h((req) => {
  const existing = flows.get(param(req, 'id'));
  if (!existing) throw bad('Flow not found');
  const body = req.body as Flow;
  return flows.save({ ...existing, name: body.name ?? existing.name, siteId: body.siteId ?? existing.siteId, steps: body.steps ?? existing.steps });
}));
app.post('/api/flows/:id/duplicate', h((req) => {
  const f = flows.get(param(req, 'id'));
  if (!f) throw bad('Flow not found');
  const now = new Date().toISOString();
  return flows.save({ ...f, id: newId(), name: `${f.name} (copy)`, createdAt: now, updatedAt: now });
}));
app.post('/api/flows/import', h((req) => {
  const f = req.body as Flow;
  if (!Array.isArray(f?.steps)) throw bad('Not a flow file');
  const now = new Date().toISOString();
  return flows.save({ ...f, id: newId(), createdAt: now, updatedAt: now });
}));
app.delete('/api/flows/:id', h((req) => flows.remove(param(req, 'id'))));

// ---------- recorder ----------
app.get('/api/record', h(() => recorder.status()));
app.post('/api/record/start', h(async (req) => {
  const site = sites.get(String(req.body.siteId));
  if (!site) throw bad('Pick a site first');
  let proxy;
  if (req.body.network === 'proxy') {
    const picked = pickProxy(proxyStore.load());
    proxy = picked.proxy;
    emit('log', { msg: `Recorder: via proxy ${picked.label}`, t: new Date().toISOString() });
  }
  return recorder.start(site, String(req.body.name ?? ''), pickBrowser(req.body.browser ?? req.body.channel), proxy);
}));

// ---------- proxy ----------
const cleanProxy = (b: Partial<ProxySettings>): ProxySettings => {
  const d = defaultProxySettings();
  return {
    protocol: (['http', 'https', 'socks5'] as const).includes(b.protocol as never) ? b.protocol! : d.protocol,
    list: String(b.list ?? ''),
    rotation: b.rotation === 'random' ? 'random' : 'roundRobin',
    freshSession: b.freshSession !== false,
    rotateUrl: String(b.rotateUrl ?? '').trim(),
    rotateWaitMs: Math.max(0, Number(b.rotateWaitMs) || 0),
    checkExit: b.checkExit !== false,
    expectCountry: String(b.expectCountry ?? '').trim().toUpperCase().slice(0, 2),
    saveData: b.saveData !== false,
  };
};
const proxyInfo = (s: ProxySettings) => {
  const { ok, bad: invalid } = parseProxyList(s);
  return { settings: s, valid: ok.length, invalid, perRequest: ok.filter(isPerRequestRotation).length };
};
app.get('/api/proxy', h(() => proxyInfo(proxyStore.load())));
app.put('/api/proxy', h((req) => {
  const s = cleanProxy(req.body ?? {});
  if (s.rotateUrl && !/^https?:\/\//i.test(s.rotateUrl)) throw bad('Change-IP link must start with http:// or https://');
  proxyStore.save(s);
  return proxyInfo(s);
}));
// test the (unsaved) list: every proxy, 10 at a time (a long list doesn't open hundreds of connections at once)
app.post('/api/proxy/test', h(async (req) => {
  const s = cleanProxy(req.body ?? {});
  const { ok } = parseProxyList(s);
  if (!ok.length) throw bad('No valid proxy lines to test');
  const results: Array<{ line: number; proxy: string; perRequest: boolean } & Awaited<ReturnType<typeof testProxy>>> = new Array(ok.length);
  let next = 0;
  const worker = async () => {
    while (next < ok.length) {
      const i = next++;
      const proxy = withSession(ok[i], s.freshSession);
      results[i] = { line: i + 1, proxy: describeProxy(proxy), perRequest: isPerRequestRotation(ok[i]), ...(await testProxy(proxy)) };
    }
  };
  await Promise.all(Array.from({ length: Math.min(10, ok.length) }, worker));
  return { results, tested: ok.length, total: ok.length };
}));
app.post('/api/proxy/rotate', h(async (req) => {
  const s = cleanProxy(req.body ?? {});
  if (!s.rotateUrl) throw bad('No change-IP link set');
  return { response: await hitRotateUrl({ ...s, rotateWaitMs: 0 }) };
}));
app.post('/api/proxy/reset-rotation', h(() => proxyStore.setCursor(0)));
app.post('/api/record/stop', h(async () => ({ flow: await recorder.stop() })));

// ---------- rules ----------
app.get('/api/rules', h(() => rules.all()));
app.put('/api/rules', h((req) => {
  if (!Array.isArray(req.body)) throw bad('Expected a list of rules');
  rules.saveAll(req.body);
  return rules.all();
}));
app.post('/api/rules/reset', h(() => {
  rules.saveAll(defaultRules());
  return rules.all();
}));

// ---------- run configs ----------
app.get('/api/configs', h(() => configs.all()));
app.post('/api/configs', h((req) => {
  const c = req.body as RunConfig;
  if (!c.name?.trim()) throw bad('Config name is required');
  if (c.browserChannel && !allowedBrowser(c.browserChannel)) throw browserNotAllowed();
  return configs.upsert({ ...c, id: c.id || newId(), data: { ...defaultDataSettings(), ...c.data } });
}));
app.delete('/api/configs/:id', h((req) => configs.remove(param(req, 'id'))));

app.post('/api/preview', h((req) => {
  const data = { ...defaultDataSettings(), ...(req.body?.data ?? {}) };
  const n = Math.min(50, Number(req.body?.n) || 5);
  return {
    combos: jobCombos(data).length,
    identities: Array.from({ length: n }, (_, i) => generateIdentity(data, i)),
  };
}));

// ---------- test data (typed in / imported) ----------
const dsOut = (d: Dataset) => ({ ...d, errors: validateRecords(d.records), summary: datasetSummary(d) });
const getDs = (req: Request) => {
  const d = datasets.get(param(req, 'id'));
  if (!d) throw bad('Test-data set not found');
  if (syncUsedRows(d)) datasets.save(d); // rows whose Outlook account a run used count as used
  return d;
};
const fileSafe = (s: string) => s.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 60) || 'test-data';

app.get('/api/datasets', h(() =>
  datasets.all().map((full) => {
    if (syncUsedRows(full)) datasets.save(full);
    const { records, ...d } = full;
    return { ...d, summary: datasetSummary({ ...d, records }) };
  }),
));
app.post('/api/datasets', h((req) => {
  const now = new Date().toISOString();
  const name = String(req.body?.name ?? '').trim() || 'Test data';
  return dsOut(datasets.save({ id: newId(), name, records: [], createdAt: now, updatedAt: now }));
}));
app.get('/api/datasets/columns', h(() => COLUMNS));
// check one set of typed-in values (same rules as test-data rows) → { errors: { field: message } }
app.post('/api/records/validate', h((req) => ({ errors: validateRecord(normalizeRecord({ ...(req.body ?? {}), id: undefined, status: 'new' })) })));
// one random person as a test-data row (starting point for "enter values yourself")
// ---------- Airbreed portal: Lancaster Puppies breeders + listings (read only) ----------
app.get('/api/airbreed/session', h(() => airbreed.status()));
app.post('/api/airbreed/login', h((req) => airbreed.login(String(req.body?.email ?? ''), String(req.body?.password ?? ''))));
app.post('/api/airbreed/logout', h(() => airbreed.logout()));
app.get('/api/airbreed/visits', h(() => breederVisits.all()));
// Breeders screen: a puppy photo made as small as it is shown (fetched once, kept on disk)
app.get('/api/thumb', h(async (req, res) => {
  const t = await thumb(String(req.query.u ?? ''), Number(req.query.w) || 96);
  if (!t) return void res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  res.type(t.type === 'image/*' ? 'application/octet-stream' : t.type).sendFile(t.file);
}));
app.delete('/api/airbreed/visits/:id', h((req) => breederVisits.remove(param(req, 'id'))));
// send a breeder's phone (read by its run) to Airbreed again, after the sync failed
app.post('/api/airbreed/visits/:id/sync', h(async (req) => {
  const v = breederVisits.get(param(req, 'id'));
  if (!v?.phone) throw Object.assign(new Error('No phone to sync for this breeder'), { status: 400 });
  try {
    const r = await airbreed.savePhone(Number(v.id), v.phone, v.url);
    return breederVisits.upsert({ ...v, sync: r.result, syncError: undefined, portalPhone: r.phone_number });
  } catch (e) {
    breederVisits.upsert({ ...v, sync: 'failed', syncError: (e as Error).message });
    throw e;
  }
}));
app.get('/api/airbreed/listings', h((req) => airbreed.breederListings(Number(req.query.breeder), String(req.query.name ?? ''))));
app.get('/api/airbreed/breeders', h((req) => airbreed.newBreeders({ date: req.query.date ? String(req.query.date) : undefined, source: String(req.query.source ?? 'lancaster') as airbreed.Source })));

// random first + last names for test data ("Fill empty names" / "Change names"): all different, also from `avoid`
app.post('/api/names', h((req) => {
  const n = Math.floor(Number(req.body?.count) || 1);
  if (n < 1 || n > 20000) throw bad('Ask for 1 to 20000 names');
  const avoid = Array.isArray(req.body?.avoid) ? (req.body.avoid as unknown[]).map(String) : [];
  return uniqueNames(n, avoid);
}));
app.get('/api/sample-record', h(() => {
  const i = generateIdentity(defaultDataSettings(), Math.floor(Math.random() * 100000));
  const p = (n: number) => String(n).padStart(2, '0');
  return {
    email: i.email, password: i.password, firstName: i.firstName, middleName: i.middleName, lastName: i.lastName,
    dob: `${p(i.dob.mm)}/${p(i.dob.dd)}/${i.dob.yyyy}`, mobile: i.mobile, address1: i.address1, address2: i.address2,
    city: i.city, province: i.province.code, postalCode: i.postalCode, jobStatus: i.jobStatus, jobIndustry: i.jobIndustry, jobTitle: i.jobTitle,
  };
}));
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/**
 * Hands an export over: with ?save=1 (the app's buttons) it is written straight into the export folder and the
 * answer says where; otherwise it is a normal download.
 */
function deliver(req: Request, res: Response, filename: string, type: string, body: Buffer | string) {
  if (req.query.save === '1') {
    try {
      return void res.json(saveExport(filename, body));
    } catch (e) {
      return void res.status(400).json({ error: `Couldn't save the export: ${(e as Error).message}` });
    }
  }
  res.set('Content-Type', type);
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(body);
}
app.get('/api/local-settings', h(() => localSettings()));
app.put('/api/local-settings', h((req) => {
  try {
    return setExportFolder(String(req.body?.exportFolder ?? ''));
  } catch (e) {
    throw bad((e as Error).message);
  }
}));
app.post('/api/show-in-folder', h((req) => {
  try {
    showInFolder(req.body?.path ? String(req.body.path) : undefined);
  } catch (e) {
    throw bad((e as Error).message);
  }
}));
app.get('/api/datasets/template.xlsx', async (req, res) => {
  deliver(req, res, 'test-data-template.xlsx', XLSX_TYPE, await exportXlsx({ name: 'template', records: [] }));
});
app.post('/api/datasets/validate', h((req) => {
  const records = (Array.isArray(req.body?.records) ? req.body.records : []).map((r: Partial<TestRecord>) => normalizeRecord(r));
  return { errors: validateRecords(records) };
}));
app.get('/api/datasets/:id', h((req) => dsOut(getDs(req))));
app.put('/api/datasets/:id', h((req) => {
  const d = getDs(req);
  const body = req.body as { name?: string; records?: Partial<TestRecord>[] };
  const prev = new Map(d.records.map((r) => [r.id, r]));
  const records = Array.isArray(body.records)
    ? body.records.map((r) => {
        const n = normalizeRecord(r);
        // run results (status, error) are owned by the server - an open editor must not overwrite them
        const p = prev.get(n.id);
        return p ? { ...n, status: p.status, lastError: p.lastError, lastBatchId: p.lastBatchId, usedAt: p.usedAt } : { ...n, status: 'new' as const, lastError: undefined, lastBatchId: undefined, usedAt: undefined };
      })
    : d.records;
  return dsOut(datasets.save({ ...d, name: body.name?.trim() || d.name, records }));
}));
app.post('/api/datasets/:id/status', h((req) => {
  const d = getDs(req);
  const ids: string[] | undefined = Array.isArray(req.body?.ids) ? req.body.ids : undefined;
  // default: mark unused; status "used" = marked used by hand (runs skip it)
  const used = req.body?.status === 'used';
  const now = new Date().toISOString();
  for (const r of d.records) {
    if (ids && !ids.includes(r.id)) continue;
    if (used) Object.assign(r, { status: 'used', lastError: undefined, lastBatchId: undefined, usedAt: r.status === 'used' && r.usedAt ? r.usedAt : now });
    else {
      Object.assign(r, { status: 'new', lastError: undefined, lastBatchId: undefined, usedAt: undefined });
      // its Outlook account is free again too (else the row would show as used again straight away)
      const box = findMailbox(r.email);
      if (box?.kind === 'outlook' && box.acc.usedAt) ol.setInboxUsed(box.acc.id, false);
    }
  }
  return dsOut(datasets.save(d));
}));
app.post('/api/datasets/:id/import', h(async (req) => {
  const d = getDs(req);
  const { filename, base64, mode } = req.body as { filename?: string; base64?: string; mode?: 'append' | 'replace' };
  if (!filename || !base64) throw bad('No file received');
  let result;
  try {
    result = await importFile(filename, Buffer.from(base64, 'base64'));
  } catch (e) {
    throw bad((e as Error).message);
  }
  d.records = mode === 'replace' ? result.records : [...d.records, ...result.records];
  datasets.save(d);
  return { ...dsOut(d), imported: result.records.length, mapped: result.mapped, ignored: result.ignored, skippedEmpty: result.skippedEmpty };
}));
app.get('/api/datasets/:id/export', async (req, res) => {
  const d = datasets.get(param(req, 'id'));
  if (!d) return void res.status(404).send('not found');
  if (req.query.format === 'csv') return deliver(req, res, `${fileSafe(d.name)}.csv`, 'text/csv; charset=utf-8', exportCsv(d));
  deliver(req, res, `${fileSafe(d.name)}.xlsx`, XLSX_TYPE, await exportXlsx(d));
});
app.delete('/api/datasets/:id', h((req) => {
  const id = param(req, 'id');
  const users = configs.all().filter((c) => c.dataSource === 'dataset' && c.datasetId === id);
  if (users.length) throw bad(`Used by bot setup(s): ${users.map((c) => c.name).join(', ')} - switch them to another data source first`);
  datasets.remove(id);
}));
app.post('/api/suggest', h((req) => {
  const kind = req.body?.kind === 'mobile' ? 'mobile' : 'password';
  return { values: suggest(kind, { province: req.body?.province, length: Number(req.body?.length) || 12, n: Number(req.body?.n) || 1 }) };
}));

/** Mark a test-data row used/failed after a real run. */
function recordDone(datasetId: string) {
  return (recordId: string, status: 'used' | 'failed' | 'new', error: string | undefined, batchId: string) => {
    const d = datasets.get(datasetId);
    const r = d?.records.find((x) => x.id === recordId);
    if (!d || !r) return;
    // 'new': the run went fine but the row is to be used again (a breeder without a phone)
    Object.assign(r, { status, lastError: status === 'failed' ? error : undefined, lastBatchId: batchId, usedAt: status === 'new' ? undefined : new Date().toISOString() });
    datasets.save(d);
    emit('dataset', { id: d.id });
  };
}

/** "Switch email" on a run with a test-data row: the row now holds the new address */
function rowEmailSwitched(datasetId: string) {
  return (recordId: string, _from: string, to: string) => {
    const d = datasets.get(datasetId);
    const r = d?.records.find((x) => x.id === recordId);
    if (!d || !r) return;
    r.email = to;
    datasets.save(d);
    emit('dataset', { id: d.id });
  };
}

// ---------- runs ----------
app.get('/api/runs', h(() => batches.list().map((b) => ({ ...b, active: active.has(b.id) }))));
app.get('/api/runs/:id', h((req) => {
  const id = param(req, 'id');
  return active.get(id)?.batch ?? batches.get(id) ?? Promise.reject(bad('Run not found'));
}));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
app.post('/api/runs', h((req) => {
  const body = req.body as {
    configId?: string; flowId?: string; dryRun?: boolean; network?: NetworkMode; browser?: string;
    breeders?: { id?: unknown; name?: unknown; url?: unknown }[]; // Breeders tab: one run per picked breeder
    manual?: Partial<TestRecord>; // flow test with values typed in by the user instead of generated ones
    retryOf?: { batchId?: string; index?: number }; // "Retry" on a failed run: that run once more, as a new batch
  };
  // Retry: the same bot setup, the same breeder, and the same test-data row when it isn't used up
  let retryRecordId: string | undefined;
  if (body.retryOf) {
    const old = active.get(String(body.retryOf.batchId))?.batch ?? batches.get(String(body.retryOf.batchId));
    const r = old?.runs[Number(body.retryOf.index)];
    if (!old || !r) throw bad('That run is not there any more');
    if (r.status !== 'failed' && r.status !== 'stopped') throw bad('Only a failed or stopped run can be retried');
    if (old.dryRun) throw bad('Retry is for real runs - start a dry run from the flow instead');
    if (!old.configId || !configs.get(old.configId)) throw bad('The bot setup of that run no longer exists');
    body.configId = old.configId;
    body.dryRun = false;
    body.breeders = r.breeder ? [r.breeder] : undefined;
    retryRecordId = r.recordId;
  }
  const { configId, flowId, dryRun, network: netOverride, browser: browserOverride, manual, breeders: breederIn } = body;
  let manualRec: TestRecord | undefined;
  if (manual) {
    manualRec = normalizeRecord({ ...manual, id: undefined, status: 'new' });
    const errs = validateRecord(manualRec);
    if (Object.keys(errs).length)
      throw bad(`Check the values you entered - ${Object.entries(errs).map(([k, v]) => `${COLUMNS.find((c) => c.key === k)?.label ?? k}: ${v}`).join('; ')}`);
  }
  // breeder runs: one real run per picked breeder, each opening its breeder's profile once the account is made
  let breeders: BreederTarget[] | undefined;
  if (breederIn !== undefined) {
    if (!Array.isArray(breederIn) || !breederIn.length) throw bad('Pick at least one breeder');
    if (!configId) throw bad('Pick a bot setup for the breeder run');
    if (dryRun || manual) throw bad('A breeder run is a real run - not a dry run');
    const seen = new Set<number>();
    breeders = breederIn.map((b) => {
      const id = Number(b?.id);
      const url = String(b?.url ?? '').trim();
      if (!Number.isFinite(id)) throw bad('A picked breeder has no id');
      if (!/^https?:\/\//i.test(url)) throw bad(`${String(b?.name ?? 'A breeder')} has no profile link`);
      if (seen.has(id)) throw bad(`${String(b?.name ?? 'A breeder')} was picked twice`);
      seen.add(id);
      return { id, name: String(b?.name ?? '').trim() || `Breeder ${id}`, url };
    });
    if (breeders.length > 500) throw bad('Pick at most 500 breeders at a time');
  }
  const browser = pickBrowser(browserOverride);
  let config: RunConfig | undefined = configId ? configs.get(configId) : undefined;
  if (configId && !config) throw bad('Config not found');
  const flow = flows.get(flowId || config?.flowId || '');
  if (!flow) throw bad(config ? `The flow of “${config.name}” no longer exists - pick a flow in the bot setup and save it` : 'Pick a flow');
  const site = sites.get(config?.siteId || flow.siteId);
  if (!site) throw bad('The flow/config points to a site that no longer exists');
  if (!flow.steps.length) throw bad('Flow has no steps');
  if (recorder.session) throw bad('Stop the recorder before running');
  const network: NetworkMode = (netOverride ?? config?.network) === 'proxy' ? 'proxy' : 'direct';
  const proxy = network === 'proxy' ? proxyStore.load() : undefined;
  if (proxy && !parseProxyList(proxy).ok.length) throw bad('Proxy selected but no valid proxies are saved - add them on the Proxy tab');
  const cfg = config ?? {
    siteId: site.id,
    flowId: flow.id,
    count: 1,
    concurrency: 1,
    headless: false,
    slowMoMs: 150,
    stepTimeoutMs: 15000,
    browserChannel: defaultBrowser(),
    success: { kind: 'none' as const, value: '', timeoutMs: 15000 },
    data: defaultDataSettings(),
  };
  // a flow test without a saved setup is always a single run (dry or real)
  const testName = `Flow test (${dryRun ? 'dry run' : 'real submit'}${manual ? ', your values' : ''})`;
  const baseCfg = config ? (manual ? { ...cfg, count: 1, concurrency: 1, name: testName } : cfg) : { ...cfg, count: 1, concurrency: 1, name: testName };
  const runCfg0 = browser ? { ...baseCfg, browserChannel: browser } : baseCfg;
  const runCfg0b = body.retryOf ? { ...runCfg0, count: 1, name: `${config?.name ?? 'Run'} · retry` } : runCfg0;
  const runCfg = breeders ? { ...runCfg0b, count: breeders.length, name: `${config?.name ?? "Run"} · ${body.retryOf ? 'retry · ' : ''}${plural(breeders.length, 'breeder')}` } : runCfg0b;
  if (!allowedBrowser(runCfg.browserChannel)) throw browserNotAllowed();

  // test data entered by the user: one valid, not-yet-used row per run
  let records: TestRecord[] | undefined;
  let dataset: { id: string; name: string } | undefined;
  if (manualRec) {
    records = [manualRec]; // one run with exactly these values; nothing is marked used anywhere
  } else if (config?.dataSource === 'dataset') {
    const ds = config.datasetId ? datasets.get(config.datasetId) : null;
    if (!ds) throw bad('This bot setup uses your test data, but no test-data set is selected (or it was deleted)');
    // rows already taken by a batch that is still running are skipped
    const busy = new Set([...active.values()].flatMap((r) => r.batch.runs.map((x) => x.recordId).filter(Boolean)));
    let rows = eligibleRecords(ds, config.datasetPick ?? 'new').filter((r) => !busy.has(r.id));
    if (dryRun && !rows.length) {
      const errs = validateRecords(ds.records); // a dry run submits nothing, so any valid row will do
      rows = ds.records.filter((r) => !errs[r.id]);
    }
    if (!rows.length) {
      const s = datasetSummary(ds);
      throw bad(`No rows ready to run in "${ds.name}" (${s.total} rows: ${s.used} used, ${s.failed} failed, ${s.invalid} with errors). Add rows or mark rows as unused on the Test data tab.`);
    }
    if (breeders && rows.length < breeders.length)
      throw bad(`"${ds.name}" has ${plural(rows.length, 'row')} ready to run, but ${plural(breeders.length, 'breeder')} were picked - add rows, or pick fewer breeders`);
    // no run count for test data: every unused row runs (a breeder run: one row per picked breeder)
    // a retry takes the failed run's own row again (unless it got used meanwhile), else the next free one
    const same = retryRecordId ? ds.records.find((x) => x.id === retryRecordId && x.status !== 'used' && !busy.has(x.id)) : undefined;
    if (same) rows = [same, ...rows.filter((x) => x.id !== same.id)];
    records = dryRun || body.retryOf ? rows.slice(0, 1) : breeders ? rows.slice(0, breeders.length) : rows;
    dataset = { id: ds.id, name: ds.name };
  }

  const runner = new BatchRunner(
    {
      flow, site, rules: rules.all(), config: runCfg, dryRun: !!dryRun, network, proxy, records, dataset,
      onRecordDone: dataset ? recordDone(dataset.id) : undefined,
      onEmailSwitched: dataset ? rowEmailSwitched(dataset.id) : undefined,
      breeders,
      onBreederDone: (b, batchId, email, ph) =>
        breederVisits.upsert({
          id: String(b.id), name: b.name, url: b.url, at: new Date().toISOString(), batchId, email,
          ...(ph ? { phone: ph.phone, phones: ph.phones, sync: ph.sync, syncError: ph.syncError, portalPhone: ph.portalPhone } : {}),
        }),
      syncPhone: (b, phone) => airbreed.savePhone(b.id, phone, b.url),
      keepOpenMs: dryRun ? 10 * 60_000 : 0, // a dry run's window stays open until you close it (max 10 min)
    },
    emit,
  );
  active.set(runner.batch.id, runner);
  runner
    .start()
    .catch((e) => emit('log', { batchId: runner.batch.id, msg: `Batch crashed: ${e.message}` }))
    .finally(() => {
      active.delete(runner.batch.id);
      emit('batch', { id: runner.batch.id, status: runner.batch.status });
    });
  return { id: runner.batch.id };
}));
// live panel: runs in progress right now, and "show the floating panel" (picked up by the desktop shell)
app.get('/api/live', h(() => [...active.values()].flatMap((r) => r.liveSnapshots())));
app.post('/api/ui/show-live', h(() => emit('ui', { showLive: true })));

// live panel: pause / resume / run one step / step back / skip / jump / finish by hand
app.post('/api/runs/:id/control', h((req) => {
  const runner = active.get(param(req, 'id'));
  if (!runner) throw bad('This batch is no longer running');
  const { index, ...command } = (req.body ?? {}) as { index: number } & RunCommand;
  if (!['pause', 'resume', 'step', 'back', 'forward', 'jump', 'finish', 'restart'].includes(command.cmd)) throw bad('Unknown command');
  try {
    runner.control(Number(index), command as RunCommand);
  } catch (e) {
    throw bad((e as Error).message);
  }
  return { ok: true };
}));
// live panel: go on with another Temp mail inbox (a chosen unused one, or a new one)
app.post('/api/runs/:id/email', h(async (req) => {
  const runner = active.get(param(req, 'id'));
  if (!runner) throw bad('This batch is no longer running');
  const { index, email, fresh, burnOld } = (req.body ?? {}) as { index?: number; email?: string; fresh?: boolean; burnOld?: boolean };
  try {
    return await runner.switchEmail(Number(index), { email: email ? String(email) : undefined, fresh: !!fresh, burnOld: !!burnOld });
  } catch (e) {
    throw bad((e as Error).message);
  }
}));
app.post('/api/runs/:id/stop', h(async (req) => {
  const id = param(req, 'id');
  const runner = active.get(id);
  if (runner) return void (await runner.stop());
  // nothing runs it any more (left over from before the app restarted): just mark it stopped
  closeOrphanBatches((x) => x !== id);
  emit('batch', { id, status: 'stopped' });
}));
// whole batch: pause (no new runs, the current ones wait) / resume
app.post('/api/runs/:id/pause', h((req) => {
  const runner = active.get(param(req, 'id'));
  if (!runner) throw bad('This batch is no longer running');
  try {
    runner.pause();
  } catch (e) {
    throw bad((e as Error).message);
  }
  return { ok: true };
}));
app.post('/api/runs/:id/resume', h((req) => {
  const runner = active.get(param(req, 'id'));
  if (!runner) throw bad('This batch is no longer running');
  runner.resume();
  return { ok: true };
}));
app.delete('/api/runs/:id', h((req) => {
  if (active.has(param(req, 'id'))) throw bad('Stop it first');
  batches.remove(param(req, 'id'));
}));
// troubleshooting report for one run (personal data removed) - the app's "Copy report" button
app.get('/api/runs/:id/report/:index', (req, res) => {
  const id = param(req, 'id');
  const b = active.get(id)?.batch ?? batches.get(id);
  const run = b?.runs.find((r) => r.index === Number(param(req, 'index')));
  if (!b || !run) return void res.status(404).send('Run not found');
  const version = process.env.AUTOREG_VERSION || process.env.npm_package_version || '?';
  res.set('Content-Type', 'text/plain; charset=utf-8');
  res.send(buildRunReport(b, run, flows.get(b.flowId) ?? undefined, { version, playwright: playwrightVersion() }));
});
const exportName = (b: { configName: string; startedAt: string; id: string }) =>
  `${fileSafe(b.configName || 'run')}-${b.startedAt.slice(0, 16).replace(/[T:]/g, '-')}`;
app.get('/api/runs/:id/csv', (req, res) => {
  const b = batches.get(param(req, 'id'));
  if (!b) return void res.status(404).send('not found');
  deliver(req, res, `${exportName(b)}.csv`, 'text/csv; charset=utf-8', batchCsv(b));
});
app.get('/api/runs/:id/xlsx', async (req, res) => {
  const b = batches.get(param(req, 'id'));
  if (!b) return void res.status(404).send('not found');
  deliver(req, res, `${exportName(b)}.xlsx`, XLSX_TYPE, await batchXlsx(b));
});

app.post('/api/fingerprints/reset', h(() => usedFingerprints.reset()));

// ---------- all of the app's data: export / import (replaces everything) / clear ----------
const dataBusy = () => {
  if (active.size) throw bad('Stop the runs in progress first');
  if (recorder.session) throw bad('Stop the recording first');
};
app.get('/api/data/export', (req, res) => {
  const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
  deliver(req, res, `lancaster-helper-backup_${stamp}.autoreg`, 'application/octet-stream', exportBackup(APP_VERSION));
});
// the backup file arrives as the raw request body (it can be large: screenshots are part of it)
app.post('/api/data/import/check', express.raw({ type: () => true, limit: '2gb' }), h((req) => readBackup(req.body as Buffer).info));
app.post('/api/data/import', express.raw({ type: () => true, limit: '2gb' }), h((req) => {
  dataBusy();
  const info = importBackup(req.body as Buffer);
  if (VARIANT) seedVariant(VARIANT); // a locked variant keeps its own sites and flows
  emit('ui', { reload: true });
  return info;
}));
app.post('/api/data/clear', h(() => {
  dataBusy();
  clearAllData();
  if (VARIANT) seedVariant(VARIANT);
  emit('ui', { reload: true });
}));

// ---------- locked variants (main app only - blocked above inside a variant) ----------
const cleanVariant = (b: Partial<VariantDef>, prev?: VariantDef): VariantDef => {
  const now = new Date().toISOString();
  const ids = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  return {
    id: prev?.id ?? newId(),
    name: String(b.name ?? prev?.name ?? '').trim() || 'New variant',
    flowIds: ids(b.flowIds ?? prev?.flowIds),
    browsers: ids(b.browsers ?? prev?.browsers).filter(isBrowserChoice),
    includeRules: (b.includeRules ?? prev?.includeRules) !== false,
    configIds: ids(b.configIds ?? prev?.configIds),
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
    lastBuild: prev?.lastBuild,
  };
};
const getVariant = (req: Request) => variants.get(param(req, 'id')) ?? Promise.reject(bad('Variant not found'));
const variantOut = (v: VariantDef) => ({ ...v, building: buildingId() === v.id });
app.get('/api/variants', h(() => ({ items: variants.all().map(variantOut), support: buildSupport(), building: buildingId() })));
app.post('/api/variants', h((req) => variantOut(variants.upsert(cleanVariant(req.body ?? {})))));
app.put('/api/variants/:id', h(async (req) => variantOut(variants.upsert(cleanVariant(req.body ?? {}, await getVariant(req))))));
app.delete('/api/variants/:id', h((req) => {
  if (buildingId() === param(req, 'id')) throw bad('It is being built - wait for the build to finish');
  variants.remove(param(req, 'id'));
}));
app.get('/api/variants/:id/log', h((req) => ({ lines: buildLog(param(req, 'id')), building: buildingId() === param(req, 'id') })));
// the variant file itself: build it elsewhere with `npm run build:variant -- <file>`
app.get('/api/variants/:id/package', async (req, res, next) => {
  try {
    const def = await getVariant(req);
    const profile = makeProfile(def, APP_VERSION);
    deliver(req, res, `${profile.slug}.variant.json`, 'application/json', JSON.stringify(profile, null, 2));
  } catch (e) {
    next(Object.assign(e as Error, { status: 400 }));
  }
});
app.post('/api/variants/:id/build', h(async (req) => {
  const support = buildSupport();
  if (!support.ok) throw bad(support.reason!);
  const def = await getVariant(req);
  let profile;
  try {
    profile = makeProfile(def, APP_VERSION);
  } catch (e) {
    throw bad((e as Error).message);
  }
  try {
    startBuild(def, profile, emit);
  } catch (e) {
    throw bad((e as Error).message);
  }
  return variantOut(variants.get(def.id)!);
}));
app.post('/api/variants/:id/reveal', h(async (req) => {
  const exe = (await getVariant(req)).lastBuild?.exe;
  if (!exe) throw bad('Not built yet');
  try {
    revealFile(exe);
  } catch (e) {
    throw bad((e as Error).message);
  }
}));

// ---------- temp mail (test tab): disposable inboxes on mail.tm ----------
app.get('/api/tempmail', h(() => tempMails.all().map(tm.publicAccount).sort((a, b) => b.createdAt.localeCompare(a.createdAt))));
app.get('/api/tempmail/domains', h(() => tm.domains()));
app.post('/api/tempmail', h(async (req) => {
  const b = req.body ?? {};
  const count = Math.floor(Number(b.count) || 1);
  if (count < 1 || count > 200) throw bad('Make between 1 and 200 inboxes at a time');
  const out = await tm.createMany(count, { domain: b.domain ? String(b.domain) : undefined, prefix: b.prefix ? String(b.prefix) : undefined, password: b.password ? String(b.password) : undefined });
  if (!out.made.length && out.error) throw Object.assign(new Error(out.error), { status: 502 });
  return { made: out.made.map(tm.publicAccount), error: out.error };
}));
app.post('/api/tempmail/check-all', h(() => tm.checkAll()));
app.post('/api/tempmail/:id/used', h((req) => tm.publicAccount(tm.setInboxUsed(param(req, 'id'), !!req.body?.used))));
app.get('/api/tempmail/:id/messages', h((req) => tm.messages(param(req, 'id'))));
app.get('/api/tempmail/:id/messages/:mid', h((req) => tm.message(param(req, 'id'), param(req, 'mid'))));
app.delete('/api/tempmail/:id', h((req) => tm.remove(param(req, 'id'), req.query.remote !== '0')));

// ---------- Outlook (your own accounts, read off Outlook on the web in their own browser profiles) ----------
app.get('/api/outlook', h(() => ({ accounts: ol.list(), signingIn: ol.signingInId() })));
app.post('/api/outlook', h(async (req) => {
  const out = await ol.addMany(String(req.body?.text ?? ''));
  if (!out.added.length && !out.updated.length) throw bad(out.skipped.length ? `No account found in that text: put one "email password" on each line` : 'Paste at least one "email password" line');
  return out;
}));
app.post('/api/outlook/signin', h((req) => ol.startSignIn((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String))));
app.post('/api/outlook/signin/cancel', h(() => ol.cancelAll()));
app.post('/api/outlook/check-all', h(() => ol.checkAll()));
app.post('/api/outlook/:id/used', h((req) => ol.setInboxUsed(param(req, 'id'), !!req.body?.used)));
app.get('/api/outlook/:id/password', h(async (req) => ({ password: await ol.password(param(req, 'id')) })));
app.get('/api/outlook/:id/messages', h((req) => ol.messages(param(req, 'id'))));
app.get('/api/outlook/:id/messages/:mid', h((req) => ol.message(param(req, 'id'), param(req, 'mid'))));
app.delete('/api/outlook/:id', h((req) => ol.remove(param(req, 'id'))));
// pickers (test data, values dialog, switch email): every unused Temp mail inbox and signed-in Outlook account
app.get('/api/mailboxes', h(() => unusedForPickers()));

app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  res.status(err.status ?? 500).json({ error: err.message });
});

// Playwright can throw from inside its own connection when a browser closes while it is still
// delivering an event (e.g. Stop pressed while a page is open: "Object with guid … was not bound
// in the connection"). Nothing can catch that, and it used to take the whole app down.
// Errors from Playwright's code are logged and survived; anything else still stops the server.
const fromPlaywright = (e: unknown) => e instanceof Error && /[\\/]playwright-core(-camoufox)?[\\/]/.test(e.stack ?? '');
process.on('uncaughtException', (e) => {
  if (!fromPlaywright(e)) {
    console.error(e);
    process.exit(1);
  }
  console.error('[recovered] browser connection error:', e.message);
  emit('log', { msg: `Browser connection error (recovered, nothing lost): ${e.message.split('\n')[0]}`, t: new Date().toISOString() });
});
process.on('unhandledRejection', (e) => {
  if (!fromPlaywright(e)) {
    console.error('Unhandled rejection:', e);
    process.exit(1);
  }
  console.error('[recovered] browser connection error:', (e as Error).message);
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Lancaster Helper running →  http://localhost:${PORT}\n  data folder: ${DATA_DIR}\n`);
});

const shutdown = async () => {
  await recorder.stop().catch(() => {});
  for (const r of active.values()) await r.stop().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
