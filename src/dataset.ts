// Test data typed in / imported by the user: column mapping, normalising, validation, Excel/CSV import + export.
import ExcelJS from 'exceljs';
import { EMPLOYED_STATUS, INDUSTRY_TITLES, JOB_INDUSTRIES, JOB_STATUSES, JOB_TITLES, PROVINCES } from './catalog';
import { generateIdentity, makeMobile, makePassword } from './runner/identity';
import { newId } from './store';
import { findMailbox } from './mailboxes';
import { APP_NAME } from './variant';
import type { DataSettings, Dataset, Identity, RecordField, RecordStatus, TestRecord } from './types';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export interface ColumnDef {
  key: RecordField;
  label: string;
  required: boolean;
  aliases: string[];
}

/** Columns in the order shown in the grid and written to Excel/CSV. Aliases are matched after normalising headers. */
export const COLUMNS: ColumnDef[] = [
  { key: 'email', label: 'Email', required: true, aliases: ['email', 'emailaddress', 'mail', 'emailid'] },
  { key: 'firstName', label: 'First name', required: true, aliases: ['firstname', 'first', 'givenname', 'fname', 'forename'] },
  { key: 'lastName', label: 'Last name', required: true, aliases: ['lastname', 'last', 'surname', 'familyname', 'lname'] },
];
/** columns of the earlier sign-up form: still read from older files and kept on rows, but not shown */
const OLD_COLUMNS: ColumnDef[] = [
  { key: 'email', label: 'Email', required: true, aliases: ['email', 'emailaddress', 'mail', 'emailid'] },
  { key: 'password', label: 'Password', required: true, aliases: ['password', 'pass', 'pwd', 'passcode'] },
  { key: 'firstName', label: 'First name', required: true, aliases: ['firstname', 'first', 'givenname', 'fname', 'forename'] },
  { key: 'middleName', label: 'Middle name', required: false, aliases: ['middlename', 'middle', 'mname', 'middleinitial'] },
  { key: 'lastName', label: 'Last name', required: true, aliases: ['lastname', 'last', 'surname', 'familyname', 'lname'] },
  { key: 'dob', label: 'DOB (MM/DD/YYYY)', required: true, aliases: ['dob', 'dobmmddyyyy', 'dateofbirth', 'birthdate', 'birthday', 'dateofbirthmmddyyyy'] },
  { key: 'mobile', label: 'Mobile', required: true, aliases: ['mobile', 'mobilenumber', 'mobileno', 'phone', 'phonenumber', 'phoneno', 'cell', 'cellphone', 'tel', 'telephone'] },
  { key: 'address1', label: 'Address line 1', required: true, aliases: ['address1', 'addressline1', 'address', 'street', 'streetaddress', 'addr1'] },
  { key: 'address2', label: 'Address line 2', required: false, aliases: ['address2', 'addressline2', 'apt', 'suite', 'unit', 'addr2'] },
  { key: 'city', label: 'City', required: true, aliases: ['city', 'town', 'municipality'] },
  { key: 'province', label: 'Province', required: true, aliases: ['province', 'prov', 'provincecode', 'state', 'region', 'territory'] },
  { key: 'postalCode', label: 'Postal code', required: true, aliases: ['postalcode', 'postal', 'postcode', 'zip', 'zipcode'] },
  { key: 'jobStatus', label: 'Job status', required: false, aliases: ['jobstatus', 'employmentstatus', 'employment'] },
  { key: 'jobIndustry', label: 'Job industry', required: false, aliases: ['jobindustry', 'industry', 'sector'] },
  { key: 'jobTitle', label: 'Job title', required: false, aliases: ['jobtitle', 'title', 'occupation', 'position', 'profession'] },
];
const STATUS_ALIASES = ['runstatus', 'botstatus', 'used'];
const ERROR_ALIASES = ['lasterror', 'error'];
const DOB_PART_ALIASES = {
  mm: ['dobmonth', 'birthmonth', 'month', 'mm'],
  dd: ['dobday', 'birthdayday', 'day', 'dd'],
  yyyy: ['dobyear', 'birthyear', 'year', 'yyyy'],
};

export const emptyRecord = (): TestRecord => ({
  id: newId(),
  email: '', password: '', firstName: '', middleName: '', lastName: '', dob: '', mobile: '',
  address1: '', address2: '', city: '', province: '', postalCode: '',
  jobStatus: '', jobIndustry: '', jobTitle: '',
  status: 'new',
});

// ---------- normalising (applied on save / import) ----------

const canonical = (v: string, list: string[]) => list.find((x) => norm(x) === norm(v)) ?? v.trim();

export function normDob(v: unknown): string {
  if (v instanceof Date && !isNaN(v.getTime())) return `${pad(v.getUTCMonth() + 1)}/${pad(v.getUTCDate())}/${v.getUTCFullYear()}`;
  if (typeof v === 'number' && v > 1000 && v < 80000) {
    // Excel serial date
    return normDob(new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000));
  }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4})$/); // MM/DD/YYYY (month first, like the site)
  if (m) return `${pad(+m[1])}/${pad(+m[2])}/${m[3]}`;
  m = s.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})(?:[T ].*)?$/); // YYYY-MM-DD
  if (m) return `${pad(+m[2])}/${pad(+m[3])}/${m[1]}`;
  m = s.match(/^(\d{2})(\d{2})(\d{4})$/); // MMDDYYYY
  if (m) return `${m[1]}/${m[2]}/${m[3]}`;
  return s;
}

export function normPhone(v: unknown) {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return d || String(v ?? '').trim();
}

export function normProvince(v: unknown) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const p = PROVINCES.find((p) => p.code.toLowerCase() === s.toLowerCase() || norm(p.name) === norm(s));
  return p ? p.code : s;
}

export function normPostal(v: unknown) {
  const s = String(v ?? '').toUpperCase().replace(/\s+/g, '');
  return /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(s) ? `${s.slice(0, 3)} ${s.slice(3)}` : String(v ?? '').trim().toUpperCase();
}

export function normalizeRecord(r: Partial<TestRecord>): TestRecord {
  const base = emptyRecord();
  const s = (k: RecordField) => String(r[k] ?? '').trim();
  return {
    ...base,
    id: r.id || base.id,
    email: s('email').toLowerCase(),
    password: String(r.password ?? ''), // keep spaces/case exactly
    firstName: s('firstName'),
    middleName: s('middleName'),
    lastName: s('lastName'),
    dob: normDob(r.dob),
    mobile: normPhone(r.mobile),
    address1: s('address1'),
    address2: s('address2'),
    city: s('city'),
    province: normProvince(r.province),
    postalCode: normPostal(r.postalCode),
    jobStatus: s('jobStatus') ? canonical(s('jobStatus'), JOB_STATUSES) : '',
    jobIndustry: s('jobIndustry') ? canonical(s('jobIndustry'), JOB_INDUSTRIES) : '',
    jobTitle: s('jobTitle') ? canonical(s('jobTitle'), JOB_TITLES) : '',
    status: (['new', 'used', 'failed'] as RecordStatus[]).includes(r.status as RecordStatus) ? (r.status as RecordStatus) : 'new',
    lastError: r.lastError || undefined,
    lastBatchId: r.lastBatchId || undefined,
    usedAt: r.usedAt || undefined,
  };
}

// ---------- validation ----------

export type RecordErrors = Partial<Record<RecordField, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Rows whose Outlook account (or Temp mail inbox) a run already used - e.g. a breeder run that took its email
 * straight from the Outlook tab - are marked used here too. true when a row changed.
 */
export function syncUsedRows(d: { records: TestRecord[] }): boolean {
  let changed = false;
  for (const r of d.records) {
    if (r.status === 'used' || !r.email) continue;
    const box = findMailbox(r.email);
    const at = box?.acc.usedAt;
    if (!at) continue;
    Object.assign(r, { status: 'used', usedAt: at, lastError: undefined });
    changed = true;
  }
  return changed;
}

export function validateRecord(r: TestRecord): RecordErrors {
  const e: RecordErrors = {};
  for (const c of COLUMNS) if (c.required && !String(r[c.key] ?? '').trim()) e[c.key] = `${c.label} is required`;

  if (r.email && !EMAIL_RE.test(r.email.trim())) e.email = 'Not a valid email address';
  else if (r.email && r.status !== 'used') {
    // the verification code is read from the inbox, so only unused Temp mail inboxes / Outlook accounts will do
    const box = findMailbox(r.email);
    if (!box) e.email = 'Not one of your Temp mail inboxes or Outlook accounts';
    else if (box.acc.usedAt) e.email = `This ${box.kind === 'outlook' ? 'Outlook account' : 'Temp mail inbox'} was already used by a successful run`;
    else if (box.kind === 'outlook' && box.acc.status !== 'ready') e.email = 'This Outlook account is not signed in yet (Outlook tab)';
  }
  if (r.password && r.password.length < 8) e.password = 'At least 8 characters';

  if (r.dob) {
    const dob = normDob(r.dob);
    const m = dob.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) e.dob = 'Use MM/DD/YYYY';
    else {
      const [mm, dd, yyyy] = [+m[1], +m[2], +m[3]];
      const d = new Date(Date.UTC(yyyy, mm - 1, dd));
      if (d.getUTCMonth() !== mm - 1 || d.getUTCDate() !== dd) e.dob = 'Not a real date (MM/DD/YYYY)';
      else if (d.getTime() > Date.now()) e.dob = 'Date of birth is in the future';
      else if (yyyy < 1900) e.dob = 'Year looks wrong';
    }
  }

  if (r.mobile && !/^\d{10}$/.test(normPhone(r.mobile))) e.mobile = '10 digits (area code + number)';

  const prov = PROVINCES.find((p) => p.code === normProvince(r.province));
  if (r.province && !prov) e.province = 'Unknown province (use e.g. ON or Ontario)';

  if (r.postalCode) {
    const pc = normPostal(r.postalCode);
    if (!/^[A-Z]\d[A-Z] \d[A-Z]\d$/.test(pc)) e.postalCode = 'Format A1A 1A1';
    else if (prov) {
      const letters = [...new Set(prov.cities.map((c) => c[1]))];
      if (!letters.includes(pc[0])) e.postalCode = `${prov.code} postal codes start with ${letters.join(', ')}`;
    }
  }

  const status = r.jobStatus ? canonical(r.jobStatus, JOB_STATUSES) : '';
  if (status && !JOB_STATUSES.includes(status)) e.jobStatus = `One of: ${JOB_STATUSES.join(', ')} (or blank)`;
  if (r.jobIndustry && !JOB_INDUSTRIES.includes(canonical(r.jobIndustry, JOB_INDUSTRIES))) e.jobIndustry = 'Not in the industry list';
  if (r.jobTitle && !JOB_TITLES.includes(canonical(r.jobTitle, JOB_TITLES))) e.jobTitle = 'Not in the job title list';
  if (status && status !== EMPLOYED_STATUS) {
    if (r.jobIndustry) e.jobIndustry = 'Only used when job status is Employed';
    if (r.jobTitle) e.jobTitle = 'Only used when job status is Employed';
  }
  return e;
}

/** Errors per record id, including duplicate emails inside the set. */
export function validateRecords(records: TestRecord[]): Record<string, RecordErrors> {
  const out: Record<string, RecordErrors> = {};
  const seen = new Map<string, number>();
  for (const r of records) {
    const k = r.email.trim().toLowerCase();
    if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  for (const r of records) {
    const e = validateRecord(r);
    if (r.email && (seen.get(r.email.trim().toLowerCase()) ?? 0) > 1 && !e.email) e.email = 'Same email used in another row';
    if (Object.keys(e).length) out[r.id] = e;
  }
  return out;
}

export function datasetSummary(d: Dataset) {
  const errors = validateRecords(d.records);
  // ready = rows a run can take (valid + unused); readyWithFailed also counts valid failed rows
  const c = { total: d.records.length, new: 0, used: 0, failed: 0, invalid: Object.keys(errors).length, ready: 0, readyWithFailed: 0 };
  for (const r of d.records) {
    c[r.status]++;
    if (errors[r.id]) continue;
    if (r.status === 'new') c.ready++;
    if (r.status === 'new' || r.status === 'failed') c.readyWithFailed++;
  }
  return c;
}

/** Rows a run may use, in order: valid, and not used yet (optionally also failed ones). */
export function eligibleRecords(d: Dataset, pick: 'new' | 'newAndFailed' = 'new') {
  const errors = validateRecords(d.records);
  return d.records.filter((r) => !errors[r.id] && (r.status === 'new' || (pick === 'newAndFailed' && r.status === 'failed')));
}

// ---------- record → identity for the runner ----------

/** Industry + title that belong together; keeps whichever of the two is already given. */
function relatedJob(industry = '', title = '') {
  const any = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  const lc = (s: string) => s.trim().toLowerCase();
  const industries = Object.keys(INDUSTRY_TITLES);
  const ind = industries.find((k) => lc(k) === lc(industry)) ?? (title ? industries.find((k) => INDUSTRY_TITLES[k].some((t) => lc(t) === lc(title))) : undefined) ?? (industry.trim() || any(industries));
  return { industry: ind, title: title.trim() || any(INDUSTRY_TITLES[ind] ?? JOB_TITLES) };
}

/** A row → the run's person: email and names from the row; nothing else is asked for on the sign-up. */
export function recordToIdentity(r: TestRecord, d: DataSettings, index: number): Identity {
  return { ...generateIdentity(d, index), email: r.email.trim(), password: r.password || makePassword(d), firstName: r.firstName, lastName: r.lastName, middleName: '' };
}

export function oldRecordToIdentity(r: TestRecord, d: DataSettings, index: number): Identity {
  const [mm, dd, yyyy] = normDob(r.dob).split('/').map(Number);
  const prov = PROVINCES.find((p) => p.code === normProvince(r.province)) ?? PROVINCES[0];
  let job = { status: r.jobStatus, industry: r.jobIndustry, title: r.jobTitle };
  if (!job.status || (job.status === EMPLOYED_STATUS && (!job.industry || !job.title))) {
    // blank job details in the sheet → Employed, with an industry and a title that go together
    job = { status: EMPLOYED_STATUS, ...relatedJob(job.industry, job.title) };
  } else if (job.status !== EMPLOYED_STATUS) {
    job = { status: job.status, industry: '', title: '' };
  }
  return {
    email: r.email.trim(),
    password: r.password,
    firstName: r.firstName,
    middleName: r.middleName,
    lastName: r.lastName,
    dob: { yyyy, mm, dd },
    mobile: normPhone(r.mobile),
    address1: r.address1,
    address2: r.address2,
    city: r.city,
    province: { code: prov.code, name: prov.name },
    postalCode: normPostal(r.postalCode),
    jobStatus: job.status,
    jobIndustry: job.industry,
    jobTitle: job.title,
  };
}

// ---------- suggestions ----------

export function suggest(kind: 'password' | 'mobile', opts: { province?: string; length?: number; n?: number }) {
  const n = Math.max(1, Math.min(1000, opts.n ?? 1));
  if (kind === 'password') return Array.from({ length: n }, () => makePassword({ passwordMode: 'random', password: '', passwordLength: opts.length || 12 }));
  const prov = PROVINCES.find((p) => p.code === normProvince(opts.province));
  const areas = prov ? prov.areaCodes : PROVINCES.flatMap((p) => p.areaCodes);
  return Array.from({ length: n }, () => makeMobile(areas));
}

// ---------- import ----------

function cellValue(v: ExcelJS.CellValue): unknown {
  if (v == null) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    const o = v as unknown as Record<string, unknown>;
    if ('result' in o) return cellValue(o.result as ExcelJS.CellValue); // formula
    if ('richText' in o) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if ('text' in o) return cellValue(o.text as ExcelJS.CellValue); // hyperlink (emails are often links)
    if ('error' in o) return '';
    return String(v);
  }
  return v;
}

function parseCsv(text: string): unknown[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function readTable(filename: string, buf: Buffer): Promise<unknown[][]> {
  const ext = filename.toLowerCase().split('.').pop();
  if (ext === 'csv' || ext === 'txt') return parseCsv(buf.toString('utf8').replace(/^﻿/, ''));
  if (ext === 'xls') throw new Error('Old .xls files are not supported - in Excel use File → Save As → .xlsx (or .csv) and import that.');
  if (ext !== 'xlsx') throw new Error('Import an .xlsx or .csv file');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets.find((w) => w.actualRowCount > 0 && w.state === 'visible') ?? wb.worksheets[0];
  if (!ws) return [];
  const rows: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = (row.values as ExcelJS.CellValue[]).slice(1); // exceljs rows are 1-based
    rows.push(vals.map(cellValue));
  });
  return rows;
}

type ColTarget = RecordField | 'status' | 'lastError' | 'dobMM' | 'dobDD' | 'dobYYYY' | null;

function mapHeader(h: unknown): ColTarget {
  const n = norm(String(h ?? ''));
  if (!n) return null;
  for (const c of [...COLUMNS, ...OLD_COLUMNS]) if (c.aliases.includes(n)) return c.key;
  if (STATUS_ALIASES.includes(n)) return 'status';
  if (ERROR_ALIASES.includes(n)) return 'lastError';
  if (DOB_PART_ALIASES.mm.includes(n)) return 'dobMM';
  if (DOB_PART_ALIASES.dd.includes(n)) return 'dobDD';
  if (DOB_PART_ALIASES.yyyy.includes(n)) return 'dobYYYY';
  return null;
}

export interface ImportResult {
  records: TestRecord[];
  mapped: { column: string; field: string }[];
  ignored: string[];
  skippedEmpty: number;
}

export async function importFile(filename: string, buf: Buffer): Promise<ImportResult> {
  const table = await readTable(filename, buf);
  // header = first of the first 10 rows that maps at least 2 known columns
  let hIdx = -1;
  let targets: ColTarget[] = [];
  for (let i = 0; i < Math.min(10, table.length); i++) {
    const t = table[i].map(mapHeader);
    if (t.filter(Boolean).length >= 2) {
      hIdx = i;
      targets = t;
      break;
    }
  }
  if (hIdx < 0) throw new Error(`Couldn't find a header row. The first row should have column names like: ${COLUMNS.map((c) => c.label).join(', ')}. Download the template to see the layout.`);

  const header = table[hIdx];
  const labelOf = (k: string) => [...COLUMNS, ...OLD_COLUMNS].find((c) => c.key === k)?.label ?? k;
  const mapped = targets.map((t, i) => (t ? { column: String(header[i]), field: labelOf(t) } : null)).filter((x): x is { column: string; field: string } => !!x);
  const ignored = header.map(String).filter((h, i) => h.trim() && !targets[i]);

  const records: TestRecord[] = [];
  let skippedEmpty = 0;
  for (const row of table.slice(hIdx + 1)) {
    const raw: Record<string, unknown> = {};
    targets.forEach((t, i) => {
      if (t) raw[t] = row[i];
    });
    if (!Object.values(raw).some((v) => String(v ?? '').trim())) {
      skippedEmpty++;
      continue;
    }
    if (!raw.dob && (raw.dobMM || raw.dobDD || raw.dobYYYY)) raw.dob = `${raw.dobMM ?? ''}/${raw.dobDD ?? ''}/${raw.dobYYYY ?? ''}`;
    const status = String(raw.status ?? '').trim().toLowerCase();
    records.push(
      normalizeRecord({
        ...(raw as Partial<TestRecord>),
        mobile: raw.mobile as string, // numbers from Excel are handled by normPhone
        status: (['new', 'used', 'failed'].includes(status) ? status : 'new') as RecordStatus,
        lastError: raw.lastError ? String(raw.lastError) : undefined,
        id: undefined,
      }),
    );
  }
  return { records, mapped, ignored, skippedEmpty };
}

// ---------- export ----------

const EXPORT_COLS = [...COLUMNS.map((c) => ({ key: c.key as string, label: c.label })), { key: 'status', label: 'Run status' }, { key: 'lastError', label: 'Last error' }];

export function exportCsv(d: Dataset) {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [EXPORT_COLS.map((c) => q(c.label)).join(',')];
  for (const r of d.records) lines.push(EXPORT_COLS.map((c) => q((r as unknown as Record<string, unknown>)[c.key])).join(','));
  return '﻿' + lines.join('\r\n'); // BOM so Excel opens UTF-8 correctly
}

/** Excel file of the rows (email, first name, last name, run status). Also used (with no rows) as the import template. */
export async function exportXlsx(d: Pick<Dataset, 'name' | 'records'>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = APP_NAME;
  const ws = wb.addWorksheet('Test data', { views: [{ state: 'frozen', ySplit: 1 }] });

  ws.columns = EXPORT_COLS.map((c) => ({
    header: c.label,
    key: c.key,
    width: { email: 32, firstName: 18, lastName: 18, lastError: 40 }[c.key] ?? 16,
    style: { numFmt: '@' }, // as text
  }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2557D6' } };
  head.height = 20;
  COLUMNS.forEach((c, i) => {
    if (c.required) ws.getCell(1, i + 1).note = 'Required';
  });
  ws.getCell(1, 1).note = 'Use inboxes made on the Temp mail tab, so the verification code can be read';
  for (const r of d.records) ws.addRow(Object.fromEntries(EXPORT_COLS.map((c) => [c.key, (r as unknown as Record<string, unknown>)[c.key] ?? ''])));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
