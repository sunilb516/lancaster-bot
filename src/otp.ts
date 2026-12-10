// Verification codes ("We sent a verification code to your email address"): read from the run's Temp mail inbox.
import { tempMails } from './store';
import * as tm from './tempmail';
import { codeFromHtml, codeFromWords } from './tempmail';

/**
 * The code in one mail: its otp-code element (letters + digits, e.g. RWKXF6); when the provider removed that class
 * (Guerrilla Mail), the element after "Your verification code" or "Your code is …"; else a number in the text.
 */
export function codeInMail(m: { subject?: string; text?: string; html?: string }, digits = 6): string | null {
  const html = m.html ?? '';
  return codeFromHtml(html) ?? codeFromWords(m.subject ?? '', m.text ?? '', html) ?? pickCode(`${m.subject ?? ''}\n${m.text || html.replace(/<[^>]+>/g, ' ')}`, digits);
}

/**
 * Where codes come from. Normally the Temp mail inbox of the run's email; the self-test plugs in its mock site here.
 * One look: the newest code sent to `email` at or after `since` (ms), or null when nothing has arrived yet.
 */
export type OtpSource = (email: string, since: number) => Promise<string | null>;
let override: OtpSource | null = null;
export const setOtpSource = (fn: OtpSource | null) => void (override = fn);
/** self-test only: wait at most this long for a code */
let waitCap: number | null = null;
export const setOtpWaitForTest = (ms: number | null) => void (waitCap = ms);

/** The code in a mail: prefer one with `digits` digits (default 6), else any 4-8 digit number that isn't a year. */
export function pickCode(text: string, digits = 6): string | null {
  const all = [...text.matchAll(/(?<![\d#+-])(\d{4,8})(?![\d-])/g)].map((m) => m[1]).filter((c) => !/^(19|20)\d\d$/.test(c));
  return all.find((c) => c.length === digits) ?? all[0] ?? null;
}

const SLACK_MS = 15_000; // clocks differ a little between this PC and mail.tm

async function fromTempMail(email: string, since: number, digits: number): Promise<string | null> {
  const acc = tempMails.all().find((a) => a.address.toLowerCase() === email.trim().toLowerCase());
  if (!acc)
    throw new Error(
      `Can't read the verification code: ${email} is not a Temp mail inbox. Use an inbox from the Temp mail tab.`,
    );
  const list = (await tm.messages(acc.id)).filter((m) => Date.parse(m.createdAt) >= since - SLACK_MS).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const m of list) {
    const c = codeInMail(await tm.message(acc.id, m.id), digits);
    if (c) return c;
  }
  return null;
}

export interface OtpWait {
  since: number;
  digits?: number;
  timeoutMs?: number;
  signal?: { aborted: boolean; reason?: string };
  /** progress for the live panel / log */
  say?: (msg: string) => void;
}

/** Wait for the verification code sent to `email` (checks every 3 s, up to 2 minutes by default). */
export async function waitForOtp(email: string, o: OtpWait): Promise<string> {
  const timeoutMs = waitCap ?? o.timeoutMs ?? 120_000;
  const digits = o.digits && o.digits > 0 ? o.digits : 6;
  const deadline = Date.now() + timeoutMs;
  o.say?.(`waiting for the verification code sent to ${email}…`);
  for (;;) {
    if (o.signal?.aborted) throw new Error(o.signal.reason ?? 'Interrupted');
    let code: string | null = null;
    try {
      code = override ? await override(email, o.since) : await fromTempMail(email, o.since, digits);
    } catch (e) {
      if (/not a Temp mail inbox/.test((e as Error).message)) throw e;
      o.say?.(`checking the inbox failed (${(e as Error).message}) - trying again`);
    }
    if (code) return code;
    if (Date.now() > deadline) throw new Error(`No verification code arrived at ${email} within ${Math.round(timeoutMs / 1000)} s`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}
