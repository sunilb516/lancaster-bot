// Random first + last names for runs and test data: one big pool from several English-speaking locales,
// so the same full name hardly ever comes up twice.
import crypto from 'node:crypto';
import { allFakers } from '@faker-js/faker';

const LOCALES = ['en', 'en_CA', 'en_US', 'en_GB', 'en_AU', 'en_IE', 'en_ZA', 'en_NG', 'en_IN'] as const;
const GOOD = /^[A-Za-z][A-Za-z'’-]*(?: [A-Za-z][A-Za-z'’-]*)?$/;

function pool(key: 'first_name' | 'last_name'): string[] {
  const out = new Set<string>();
  for (const l of LOCALES) {
    const v = (allFakers as unknown as Record<string, { rawDefinitions?: { person?: Record<string, unknown> } }>)[l]?.rawDefinitions?.person?.[key];
    const list = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v as Record<string, unknown>).flat() : [];
    for (const n of list) if (typeof n === 'string' && GOOD.test(n.trim()) && n.trim().length >= 2) out.add(n.trim());
  }
  return [...out];
}

export const FIRST_NAMES = pool('first_name');
export const LAST_NAMES = pool('last_name');

const any = (a: string[]) => a[crypto.randomInt(a.length)];

export const randomName = () => ({ firstName: any(FIRST_NAMES), lastName: any(LAST_NAMES) });

/**
 * `n` random names, all different from each other and from the full names in `avoid` ("First Last", any case).
 */
export function uniqueNames(n: number, avoid: Iterable<string> = []): { firstName: string; lastName: string }[] {
  const seen = new Set([...avoid].map((s) => s.trim().toLowerCase()));
  const out: { firstName: string; lastName: string }[] = [];
  for (let tries = 0; out.length < n && tries < n * 50; tries++) {
    const p = randomName();
    const key = `${p.firstName} ${p.lastName}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}
