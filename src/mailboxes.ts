// The mailboxes runs take their email from: Temp mail inboxes and your Outlook accounts. Either way the run
// reads its verification code from it, and a successful run marks it used.
import * as ol from './outlook';
import * as tm from './tempmail';
import type { OutlookAccount, TempMailAccount } from './types';

export type MailSource = 'tempmail' | 'outlook';
export type Mailbox = { kind: 'tempmail'; acc: TempMailAccount } | { kind: 'outlook'; acc: OutlookAccount };

/** the saved Temp mail inbox or Outlook account with this address */
export function findMailbox(email: string): Mailbox | undefined {
  const o = ol.findAccount(email);
  if (o) return { kind: 'outlook', acc: o };
  const t = tm.findInbox(email);
  return t ? { kind: 'tempmail', acc: t } : undefined;
}

export const sourceLabel = (s: MailSource) => (s === 'outlook' ? 'Outlook account' : 'Temp mail inbox');

/** an unused mailbox for a run from this source (Temp mail makes a new inbox when none is left; Outlook can't) */
export async function claimMailbox(source: MailSource = 'tempmail'): Promise<string> {
  if (source === 'outlook') return ol.claimInbox().address;
  try {
    return (await tm.claimInbox()).address;
  } catch (e) {
    throw new Error(`No unused Temp mail inbox left and a new one couldn't be made: ${(e as Error).message}`);
  }
}

export const holdMailbox = (email: string) => (ol.findAccount(email) ? ol.holdInbox(email) : tm.holdInbox(email));
export const isClaimed = (email: string) => ol.isClaimed(email) || tm.isClaimed(email);
export const releaseMailbox = (email: string) => {
  ol.releaseInbox(email);
  tm.releaseInbox(email);
};
/** a run with this email succeeded (or burnt it): used from now on. false when it is neither kind. */
export const markMailboxUsed = (email: string, usedBy: string) => ol.markInboxUsed(email, usedBy) || tm.markInboxUsed(email, usedBy);

/**
 * A run just got this address: for an Outlook account, note the mail already in it (so the code mail is told
 * apart without comparing clocks) and open its Outlook in the background early. Nothing for Temp mail.
 */
export function primeMailbox(email: string) {
  const o = ol.findAccount(email);
  if (o && o.status === 'ready') ol.takeBaseline(o.id);
}

/** the newest mail of the mailbox (summary), and one mail in full */
export const mailList = (m: Mailbox) => (m.kind === 'outlook' ? ol.messages(m.acc.id) : tm.messages(m.acc.id));
export const mailOne = (m: Mailbox, id: string) => (m.kind === 'outlook' ? ol.message(m.acc.id, id) : tm.message(m.acc.id, id));

/** everything a picker may offer: unused Temp mail inboxes and unused signed-in Outlook accounts */
export function unusedForPickers() {
  // Outlook accounts only (Temp mail is no longer offered)
  return [
    ...ol
      .list()
      .filter((a) => !a.usedAt && a.status === 'ready')
      .map((a) => ({ id: a.id, provider: 'outlook' as const, address: a.address, createdAt: a.createdAt, count: a.count, unseen: a.unseen })),
  ];
}
