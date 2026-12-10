import { fakerEN_CA as faker } from '@faker-js/faker';
import { randomName } from '../names';
import crypto from 'node:crypto';
import { EMPLOYED_STATUS, JOB_INDUSTRIES, JOB_STATUSES, JOB_TITLES, PROVINCES } from '../catalog';
import type { DataSettings, FieldType, Identity, Step } from '../types';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pick = <T>(a: T[]): T => a[crypto.randomInt(a.length)];
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const randStr = (n: number) => {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: n }, () => abc[crypto.randomInt(abc.length)]).join('');
};

// ---------- job combinations ----------

export interface JobCombo {
  status: string;
  industry: string;
  title: string;
}

export function jobCombos(d: DataSettings): JobCombo[] {
  const statuses = d.jobStatuses.length ? d.jobStatuses : JOB_STATUSES;
  const industries = d.jobIndustries.length ? d.jobIndustries : JOB_INDUSTRIES;
  const titles = d.jobTitles.length ? d.jobTitles : JOB_TITLES;
  const out: JobCombo[] = [];
  for (const status of statuses) {
    if (status !== EMPLOYED_STATUS) out.push({ status, industry: '', title: '' });
    else for (const industry of industries) for (const title of titles) out.push({ status, industry, title });
  }
  return out;
}

export function pickJob(d: DataSettings, index: number): JobCombo {
  if (d.comboMode === 'cycle') {
    // walk statuses round-robin; Employed walks industry x title
    const statuses = d.jobStatuses.length ? d.jobStatuses : JOB_STATUSES;
    const industries = d.jobIndustries.length ? d.jobIndustries : JOB_INDUSTRIES;
    const titles = d.jobTitles.length ? d.jobTitles : JOB_TITLES;
    const status = statuses[index % statuses.length];
    if (status !== EMPLOYED_STATUS) return { status, industry: '', title: '' };
    const k = Math.floor(index / statuses.length);
    return { status, industry: industries[k % industries.length], title: titles[Math.floor(k / industries.length) % titles.length] };
  }
  const statuses = d.jobStatuses.length ? d.jobStatuses : JOB_STATUSES;
  const status = pick(statuses);
  if (status !== EMPLOYED_STATUS) return { status, industry: '', title: '' };
  return {
    status,
    industry: pick(d.jobIndustries.length ? d.jobIndustries : JOB_INDUSTRIES),
    title: pick(d.jobTitles.length ? d.jobTitles : JOB_TITLES),
  };
}

// ---------- generators ----------

function makeEmail(d: DataSettings, first: string, last: string, index: number, yyyy: number) {
  const local = (d.emailPattern || '{first}.{last}.{rand}')
    .replace(/\{first\}/g, slug(first))
    .replace(/\{last\}/g, slug(last))
    .replace(/\{f\}/g, slug(first).slice(0, 1))
    .replace(/\{l\}/g, slug(last).slice(0, 1))
    .replace(/\{rand\}/g, randStr(5))
    .replace(/\{n\}/g, String(index + 1))
    .replace(/\{yyyy\}/g, String(yyyy))
    .replace(/[^a-z0-9._+-]/gi, '');
  return `${local}@${(d.emailDomain || 'example.com').replace(/^@/, '')}`.toLowerCase();
}

export function makePassword(d: Pick<DataSettings, 'passwordMode' | 'password' | 'passwordLength'>) {
  if (d.passwordMode === 'fixed' && d.password) return d.password;
  const len = Math.max(8, Math.min(64, d.passwordLength || 12));
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*?'];
  const all = sets.join('');
  const out = sets.map((s) => s[crypto.randomInt(s.length)]); // at least one of each class
  while (out.length < len) out.push(all[crypto.randomInt(all.length)]);
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join('');
}

function makeDob(d: DataSettings) {
  const now = new Date();
  const minAge = Math.max(0, Math.min(d.minAge, d.maxAge));
  const maxAge = Math.max(d.minAge, d.maxAge);
  // latest allowed birth date = today - minAge years; earliest = today - (maxAge+1) years + 1 day
  const latest = new Date(now.getFullYear() - minAge, now.getMonth(), now.getDate());
  const earliest = new Date(now.getFullYear() - maxAge - 1, now.getMonth(), now.getDate() + 1);
  const t = earliest.getTime() + crypto.randomInt(Math.max(1, latest.getTime() - earliest.getTime()) / 1000) * 1000;
  const dt = new Date(t);
  return { yyyy: dt.getFullYear(), mm: dt.getMonth() + 1, dd: dt.getDate() };
}

export function makeMobile(areaCodes: string[]) {
  const area = pick(areaCodes);
  let exch: string;
  do exch = `${2 + crypto.randomInt(8)}${crypto.randomInt(10)}${crypto.randomInt(10)}`;
  while (exch.endsWith('11') || exch === '555');
  return `${area}${exch}${pad(crypto.randomInt(10000), 4)}`;
}

function makePostal(firstLetter: string) {
  const L = 'ABCEGHJKLMNPRSTVWXYZ';
  const l = () => L[crypto.randomInt(L.length)];
  const n = () => String(crypto.randomInt(10));
  return `${firstLetter}${1 + crypto.randomInt(9)}${l()} ${n()}${l()}${n()}`;
}

export function generateIdentity(d: DataSettings, index: number): Identity {
  const { firstName, lastName } = randomName(); // the big name pool (src/names.ts)
  const middleName = crypto.randomInt(100) < d.middleNameChance ? faker.person.middleName() : '';
  const dob = makeDob(d);
  const provs = d.provinces.length ? PROVINCES.filter((p) => d.provinces.includes(p.code)) : PROVINCES;
  const prov = pick(provs.length ? provs : PROVINCES);
  const [city, letter] = pick(prov.cities);
  const allAreas = PROVINCES.flatMap((p) => p.areaCodes);
  const job = pickJob(d, index);
  return {
    email: makeEmail(d, firstName, lastName, index, dob.yyyy),
    password: makePassword(d),
    firstName,
    middleName,
    lastName,
    dob,
    mobile: makeMobile(d.mobileMatchProvince ? prov.areaCodes : allAreas),
    address1: faker.location.streetAddress(),
    address2: crypto.randomInt(100) < d.address2Chance ? faker.location.secondaryAddress() : '',
    city,
    province: { code: prov.code, name: prov.name },
    postalCode: makePostal(letter),
    jobStatus: job.status,
    jobIndustry: job.industry,
    jobTitle: job.title,
  };
}

/** Regenerate some fields of an identity in place (used by retry rules). */
export function regenerateFields(id: Identity, fields: FieldType[], d: DataSettings, index: number) {
  const fresh = generateIdentity(d, index);
  for (const f of fields) {
    switch (f) {
      case 'email':
      case 'confirmEmail':
        id.email = makeEmail(d, id.firstName, id.lastName, index, id.dob.yyyy);
        break;
      case 'password':
      case 'confirmPassword':
        id.password = makePassword(d);
        break;
      case 'mobile':
        id.mobile = makeMobile(d.mobileMatchProvince ? PROVINCES.find((p) => p.code === id.province.code)!.areaCodes : PROVINCES.flatMap((p) => p.areaCodes));
        break;
      case 'firstName':
      case 'lastName':
      case 'middleName':
        id[f] = fresh[f];
        break;
      case 'eSignature': // a new signature = a new name
        Object.assign(id, { firstName: fresh.firstName, lastName: fresh.lastName });
        break;
      case 'dob':
      case 'dobDay':
      case 'dobMonth':
      case 'dobYear':
        id.dob = fresh.dob;
        break;
      case 'address1':
      case 'address2':
      case 'city':
      case 'province':
      case 'postalCode':
        Object.assign(id, { address1: fresh.address1, address2: fresh.address2, city: fresh.city, province: fresh.province, postalCode: fresh.postalCode });
        break;
      case 'jobStatus':
      case 'jobIndustry':
      case 'jobTitle':
        Object.assign(id, { jobStatus: fresh.jobStatus, jobIndustry: fresh.jobIndustry, jobTitle: fresh.jobTitle });
        break;
    }
  }
}

// ---------- formatting a value for a step ----------

export function formatDate(fmt: string, dob: Identity['dob']) {
  return fmt.replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D/g, (t) => {
    switch (t) {
      case 'YYYY': return String(dob.yyyy);
      case 'YY': return String(dob.yyyy).slice(-2);
      case 'MMMM': return MONTHS[dob.mm - 1];
      case 'MMM': return MONTHS[dob.mm - 1].slice(0, 3);
      case 'MM': return pad(dob.mm);
      case 'M': return String(dob.mm);
      case 'DD': return pad(dob.dd);
      case 'D': return String(dob.dd);
    }
    return t;
  });
}

function applyMask(mask: string, digits: string) {
  if (!mask.includes('#')) return digits;
  let i = 0;
  return mask.replace(/#/g, () => digits[i++] ?? '');
}

/**
 * Value(s) to use for a step. `candidates` are alternatives tried when matching
 * dropdown options (e.g. "03", "3", "March", "Mar").
 */
export function valueFor(step: Step, id: Identity, inputType?: string): { text: string; candidates: string[] } {
  const one = (s: string) => ({ text: s, candidates: [s] });
  const f = step.format?.trim();
  switch (step.field) {
    case 'none':
    case 'static':
      return one(step.value ?? '');
    case 'email':
    case 'confirmEmail':
      return one(id.email);
    case 'password':
    case 'confirmPassword':
      return one(id.password);
    case 'firstName':
      return one(id.firstName);
    case 'middleName':
      return one(id.middleName);
    case 'lastName':
      return one(id.lastName);
    case 'eSignature': {
      // the same names the name steps use: "First Last" (never the middle name)
      const full = [id.firstName, id.lastName].map((s) => (s ?? '').trim()).filter(Boolean).join(' ');
      return one(full);
    }
    case 'dob': {
      if (inputType === 'date') return one(formatDate('YYYY-MM-DD', id.dob));
      return one(formatDate(f || 'MM/DD/YYYY', id.dob));
    }
    case 'dobMonth': {
      const c = [pad(id.dob.mm), String(id.dob.mm), MONTHS[id.dob.mm - 1], MONTHS[id.dob.mm - 1].slice(0, 3)];
      const t = f ? formatDate(f, id.dob) : c[0];
      return { text: t, candidates: [t, ...c.filter((x) => x !== t)] };
    }
    case 'dobDay': {
      const c = [pad(id.dob.dd), String(id.dob.dd)];
      const t = f ? formatDate(f, id.dob) : c[0];
      return { text: t, candidates: [t, ...c.filter((x) => x !== t)] };
    }
    case 'dobYear':
      return one(String(id.dob.yyyy));
    case 'mobile':
      return one(applyMask(f || '##########', id.mobile));
    case 'address1':
      return one(id.address1);
    case 'address2':
      return one(id.address2);
    case 'city':
      return one(id.city);
    case 'province':
      return f?.toLowerCase() === 'code'
        ? { text: id.province.code, candidates: [id.province.code, id.province.name] }
        : { text: id.province.name, candidates: [id.province.name, id.province.code] };
    case 'postalCode':
      return one(f && !f.includes(' ') ? id.postalCode.replace(' ', '') : id.postalCode);
    case 'jobStatus':
      return one(id.jobStatus);
    case 'jobIndustry':
      return one(id.jobIndustry);
    case 'jobTitle':
      return one(id.jobTitle);
    case 'otp':
      return one(id.otp ?? ''); // read from the email while the run goes
  }
  return one(step.value ?? '');
}

/** identity value used for step conditions (`when`) */
export function conditionValue(field: FieldType, id: Identity): string {
  const v = valueFor({ id: '', action: 'fill', field }, id);
  return v.text;
}
