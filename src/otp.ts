// Verification codes ("We sent a verification code to your email address"): read from the run's mailbox
// (a Temp mail inbox or one of your Outlook accounts).
import { findMailbox, mailList, mailOne } from './mailboxes';
import { newMail } from './outlook';
import { codeFromHtml, codeFromWords } from './tempmail';

/** an error in one short line (Playwright's carry a long call log) */
const short = (e: unknown) => String((e as Error)?.message ?? e).split(/\r?\n/)[0].replace(/\s*Call log:.*$/s, '').slice(0, 160);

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
/** true while the self-test supplies the codes (no real mailbox is read) */
export const otpOverridden = () => !!override;
/** self-test only: wait at most this long for a code */
let waitCap: number | null = null;
export const setOtpWaitForTest = (ms: number | null) => void (waitCap = ms);

/** The code in a mail: prefer one with `digits` digits (default 6), else any 4-8 digit number that isn't a year. */
export function pickCode(text: string, digits = 6): string | null {
  const all = [...text.matchAll(/(?<![\d#+-])(\d{4,8})(?![\d-])/g)].map((m) => m[1]).filter((c) => !/^(19|20)\d\d$/.test(c));
  return all.find((c) => c.length === digits) ?? all[0] ?? null;
}

const SLACK_MS = 15_000; // clocks differ a little between this PC and mail.tm

/** Newest first: the first code found wins. A code already tried (the site said "Wrong code") and everything older
 *  than it is passed over - only a code mailed after it can be the right one. */
async function fromMailbox(email: string, since: number, digits: number, tried: Set<string>): Promise<string | null> {
  const box = findMailbox(email);
  if (!box)
    throw new Error(
      `Can't read the verification code: ${email} is not a Temp mail inbox or Outlook account. Use one from the Temp mail or Outlook tab.`,
    );
  // Outlook: the mail that is new since the run took the account (its times are in the account's time zone,
  // so they can't be compared with this PC's clock); its inbox and Junk, newest first as Outlook lists them
  const list =
    box.kind === 'outlook'
      ? await newMail(box.acc.id, since)
      : (await mailList(box)).filter((m) => Date.parse(m.createdAt) >= since - SLACK_MS).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const m of list) {
    // Outlook's list already shows the start of the mail ("Your code is DK96YT …"): no need to open it
    const quick = box.kind === 'outlook' ? codeFromWords(m.subject ?? '', m.intro ?? '', '') : null;
    const c = quick ?? codeInMail(await mailOne(box, m.id), digits);
    if (!c) continue;
    return tried.has(c.toUpperCase()) ? null : c;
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
  /** codes the site already turned down ("Wrong code"): only a newer one is taken */
  tried?: Set<string>;
}

/** Wait for the verification code sent to `email` (checks every 3 s, up to 2 minutes by default). */
export async function waitForOtp(email: string, o: OtpWait): Promise<string> {
  const timeoutMs = waitCap ?? o.timeoutMs ?? 120_000;
  const digits = o.digits && o.digits > 0 ? o.digits : 6;
  const deadline = Date.now() + timeoutMs;
  const tried = new Set([...(o.tried ?? [])].map((c) => c.toUpperCase()));
  o.say?.(tried.size ? `waiting for a new verification code at ${email} (not ${[...tried].join(', ')})…` : `waiting for the verification code sent to ${email}…`);
  for (;;) {
    if (o.signal?.aborted) throw new Error(o.signal.reason ?? 'Interrupted');
    let code: string | null = null;
    try {
      code = override ? await override(email, o.since) : await fromMailbox(email, o.since, digits, tried);
      if (code && override && tried.has(code.toUpperCase())) code = null;
      // a second code often follows the first by a few seconds (the button was pressed twice, "Resend"...):
      // look once more and take the newest - an older code is turned down by the site
      if (code && !override) {
        await new Promise((r) => setTimeout(r, 3000));
        const newer = await fromMailbox(email, o.since, digits, tried).catch(() => null);
        if (newer && newer !== code) {
          o.say?.(`a newer code arrived (${newer}) - using that one`);
          code = newer;
        }
      }
    } catch (e) {
      if (/not a Temp mail inbox|isn't signed in yet|needs signing in again/.test((e as Error).message)) throw e;
      o.say?.(`checking the inbox failed (${short(e)}) - trying again`);
    }
    if (code) return code;
    if (Date.now() > deadline) throw new Error(`No verification code arrived at ${email} within ${Math.round(timeoutMs / 1000)} s`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}
