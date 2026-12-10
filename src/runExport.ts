// Export of one batch (bulk run): one row per iteration with status, the data it used, the browser
// fingerprint and the IP it browsed from - as CSV, or as Excel with a second sheet holding every step.
import ExcelJS from 'exceljs';
import type { Batch, RunResult } from './types';
import { APP_NAME } from './variant';

const BROWSER_NAMES: Record<string, string> = { chromium: 'Chromium', chrome: 'Google Chrome', msedge: 'Microsoft Edge', firefox: 'Firefox', camoufox: 'Camoufox' };
const pad = (n: number) => String(n).padStart(2, '0');
const when = (s?: string) => (s ? new Date(s) : undefined);
const secs = (a?: string, b?: string) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 100) / 10 : undefined);

interface Col {
  key: string;
  header: string;
  width: number;
  get: (r: RunResult, b: Batch) => unknown;
}

const COLS: Col[] = [
  { key: 'run', header: 'Run #', width: 7, get: (r) => r.index + 1 },
  { key: 'status', header: 'Status', width: 11, get: (r) => r.status },
  { key: 'started', header: 'Started', width: 20, get: (r) => when(r.startedAt) },
  { key: 'finished', header: 'Finished', width: 20, get: (r) => when(r.finishedAt) },
  { key: 'seconds', header: 'Duration (s)', width: 11, get: (r) => secs(r.startedAt, r.finishedAt) },
  { key: 'manual', header: 'Taken over by you', width: 10, get: (r) => (r.manual ? 'yes' : '') },
  { key: 'failedStep', header: 'Failed at step', width: 9, get: (r) => (r.failedStep != null ? r.failedStep + 1 : '') },
  { key: 'error', header: 'Problem', width: 40, get: (r) => r.error ?? '' },
  { key: 'rules', header: 'Rules that fired', width: 40, get: (r) => [...new Set(r.log.filter((l) => l.status === 'rule').map((l) => l.message ?? ''))].join(' | ') },
  { key: 'finalUrl', header: 'Ended on URL', width: 36, get: (r) => r.finalUrl ?? '' },
  // the data used
  { key: 'email', header: 'Email', width: 32, get: (r) => r.identity?.email },
  { key: 'password', header: 'Password', width: 16, get: (r) => r.identity?.password },
  { key: 'firstName', header: 'First name', width: 13, get: (r) => r.identity?.firstName },
  { key: 'middleName', header: 'Middle name', width: 12, get: (r) => r.identity?.middleName },
  { key: 'lastName', header: 'Last name', width: 13, get: (r) => r.identity?.lastName },
  { key: 'dob', header: 'Date of birth', width: 12, get: (r) => (r.identity ? `${pad(r.identity.dob.mm)}/${pad(r.identity.dob.dd)}/${r.identity.dob.yyyy}` : '') },
  { key: 'mobile', header: 'Mobile', width: 13, get: (r) => r.identity?.mobile },
  { key: 'address1', header: 'Address 1', width: 22, get: (r) => r.identity?.address1 },
  { key: 'address2', header: 'Address 2', width: 12, get: (r) => r.identity?.address2 },
  { key: 'city', header: 'City', width: 14, get: (r) => r.identity?.city },
  { key: 'province', header: 'Province', width: 9, get: (r) => r.identity?.province.code },
  { key: 'postalCode', header: 'Postal code', width: 10, get: (r) => r.identity?.postalCode },
  { key: 'jobStatus', header: 'Job status', width: 12, get: (r) => r.identity?.jobStatus },
  { key: 'jobIndustry', header: 'Job industry', width: 28, get: (r) => r.identity?.jobIndustry },
  { key: 'jobTitle', header: 'Job title', width: 28, get: (r) => r.identity?.jobTitle },
  // network
  { key: 'network', header: 'Network', width: 9, get: (_r, b) => (b.network === 'proxy' ? 'proxy' : 'direct') },
  { key: 'proxy', header: 'Proxy', width: 22, get: (r) => r.proxy?.label ?? '' },
  { key: 'ip', header: 'IP used', width: 16, get: (r) => r.exit?.ip ?? r.proxy?.ip ?? '' },
  { key: 'country', header: 'IP country', width: 9, get: (r) => r.exit?.country ?? r.proxy?.country ?? '' },
  { key: 'ipPlace', header: 'IP city / region', width: 20, get: (r) => [r.exit?.city ?? r.proxy?.city, r.exit?.region].filter(Boolean).join(', ') },
  // browser fingerprint (what the bot set, and what the site saw)
  { key: 'browser', header: 'Browser', width: 13, get: (_r, b) => BROWSER_NAMES[b.browser ?? ''] ?? b.browser ?? '' },
  { key: 'profile', header: 'Fingerprint profile', width: 36, get: (r) => r.fingerprint?.key ?? '' },
  { key: 'viewport', header: 'Window size', width: 11, get: (r) => r.seen?.viewport ?? (r.fingerprint ? `${r.fingerprint.viewport.width}x${r.fingerprint.viewport.height}` : '') },
  { key: 'screen', header: 'Screen', width: 11, get: (r) => r.seen?.screen ?? '' },
  { key: 'dpr', header: 'Pixel ratio', width: 8, get: (r) => r.seen?.dpr ?? r.fingerprint?.deviceScaleFactor ?? '' },
  { key: 'language', header: 'Language', width: 9, get: (r) => r.seen?.language ?? r.fingerprint?.locale ?? '' },
  { key: 'timeZone', header: 'Time zone', width: 20, get: (r) => r.seen?.timeZone ?? r.fingerprint?.timezoneId ?? '' },
  { key: 'colorScheme', header: 'Color scheme', width: 9, get: (r) => r.seen?.colorScheme ?? r.fingerprint?.colorScheme ?? '' },
  { key: 'platform', header: 'Platform', width: 10, get: (r) => r.seen?.platform ?? '' },
  { key: 'cores', header: 'CPU cores', width: 7, get: (r) => r.seen?.cores ?? '' },
  { key: 'userAgent', header: 'User agent', width: 60, get: (r) => r.seen?.userAgent ?? '' },
  { key: 'screenshot', header: 'Screenshot file', width: 22, get: (r) => r.screenshot ?? '' },
];

const text = (v: unknown) => (v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())} ${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}` : String(v ?? ''));

export function batchCsv(b: Batch): string {
  const q = (v: unknown) => `"${text(v).replace(/"/g, '""')}"`;
  const rows = b.runs.map((r) => COLS.map((c) => q(c.get(r, b))).join(','));
  return '﻿' + [COLS.map((c) => q(c.header)).join(','), ...rows].join('\r\n'); // BOM: Excel opens it as UTF-8
}

export async function batchXlsx(b: Batch): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = APP_NAME;

  const runs = wb.addWorksheet('Runs', { views: [{ state: 'frozen', ySplit: 1, xSplit: 2 }] });
  runs.columns = COLS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  for (const r of b.runs) {
    const row = runs.addRow(Object.fromEntries(COLS.map((c) => [c.key, c.get(r, b) ?? ''])));
    const fill = r.status === 'success' || r.status === 'dry-run-ok' ? 'FFE6F4EA' : r.status === 'failed' ? 'FFFCE8E6' : undefined;
    if (fill) row.getCell('status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
  }
  for (const k of ['started', 'finished']) runs.getColumn(k).numFmt = 'yyyy-mm-dd hh:mm:ss';
  runs.getRow(1).font = { bold: true };
  runs.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLS.length } };

  // every step of every iteration (typed passwords are never in the log)
  const steps = wb.addWorksheet('Steps', { views: [{ state: 'frozen', ySplit: 1 }] });
  steps.columns = [
    { header: 'Run #', key: 'run', width: 7 },
    { header: 'Step', key: 'step', width: 6 },
    { header: 'Action', key: 'action', width: 9 },
    { header: 'Field', key: 'field', width: 14 },
    { header: 'Result', key: 'status', width: 12 },
    { header: 'Value used', key: 'value', width: 30 },
    { header: 'Note', key: 'message', width: 70 },
    { header: 'Took (ms)', key: 'ms', width: 9 },
  ];
  for (const r of b.runs)
    for (const l of r.log)
      steps.addRow({ run: r.index + 1, step: l.stepIndex + 1, action: l.action, field: l.field === 'none' ? '' : l.field, status: l.status, value: l.value ?? '', message: l.message ?? '', ms: l.ms || '' });
  steps.getRow(1).font = { bold: true };
  steps.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 8 } };

  // what the batch was
  const about = wb.addWorksheet('Batch');
  about.columns = [{ width: 18 }, { width: 60 }];
  const count = (s: string) => b.runs.filter((r) => r.status === s).length;
  for (const [k, v] of [
    ['Bot setup', b.configName],
    ['Flow', b.flowName],
    ['Site', `${b.siteName} (${b.siteUrl})`],
    ['Mode', b.dryRun ? 'Dry run' : 'Real submit'],
    ['Network', b.network === 'proxy' ? 'Proxy' : 'Direct'],
    ['Browser', BROWSER_NAMES[b.browser ?? ''] ?? b.browser ?? ''],
    ['Test data', b.datasetName ?? '(generated)'],
    ['Started', when(b.startedAt)],
    ['Finished', when(b.finishedAt)],
    ['Iterations', b.total],
    ['Succeeded', count('success') + count('dry-run-ok')],
    ['Failed', count('failed')],
    ['Stopped / not run', count('stopped') + count('pending')],
  ] as [string, unknown][])
    about.addRow([k, v ?? '']).getCell(1).font = { bold: true };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
