// v5.16 Jobs: plain-code helpers (no AI, no network) that read a company's mail and decide what it means for an application.
export type MailKind = 'offer' | 'rejected' | 'interview' | 'replied';

const OFFER = /\b(offer letter|pleased to offer|job offer|happy to offer|offer of employment|extend an offer)\b/i;
const REJECT = /\b(unfortunately|regret to inform|not (be )?(moving|proceeding) forward|will not be proceeding|other candidates|not been selected|not selected|decided not to)\b/i;
const INTERVIEW = /\b(interview|shortlist(ed)?|schedule a (call|chat|discussion)|technical round|next round|assessment|coding (test|challenge)|online test|hackerrank|assignment|screening call)\b/i;
// "Thank you for applying" / "we received your application" is only an acknowledgement: it changes nothing and is not worth a ping.
const ACK = /\b(thank you for (applying|your interest)|we (have )?received your application|application (received|submitted))\b/i;

/** What a mail means, or null when it is only an acknowledgement. Order matters: an offer beats a rejection beats an interview invite. */
export function classifyMail(subject: string, snippet: string): MailKind | null {
  const t = `${subject}\n${snippet}`;
  if (OFFER.test(t)) return 'offer';
  if (REJECT.test(t)) return 'rejected';
  if (INTERVIEW.test(t)) return 'interview';
  if (ACK.test(t)) return null;
  return 'replied';
}

const SUFFIX = /\b(pvt|private|ltd|limited|inc|llc|llp|corp|corporation|co|solutions|technologies|technology|services|software|india|systems)\b\.?/g;
/** "Acme Technologies Pvt. Ltd." -> "acme" */
export function normCompany(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * True when the mail names this company. One-word names of 4 letters or fewer ("Acme", "Zoho") are too easy to hit by accident in free text,
 * so for those the sender's own domain must carry the name (hr@acme.com, jobs@mail.zoho.com). Names of 5+ letters, or two words, match in the text.
 */
export function companyMatches(company: string, haystack: string, from = ''): boolean {
  const c = normCompany(company);
  if (!c) return false;
  if (!c.includes(' ') && c.length < 5) {
    if (c.length < 3) return false;
    const domain = /@([a-z0-9.-]+)/i.exec(from)?.[1]?.toLowerCase() ?? '';
    return domain.split('.').includes(c);
  }
  const h = ` ${haystack.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ')} `;
  return h.includes(` ${c} `);
}

export const RANK: Record<string, number> = { new: 0, queued: 1, applied: 2, replied: 3, interview: 4, offer: 5, rejected: 3, ignored: 0 };
/** A mail can only move a job forward (applied -> replied -> interview -> offer) or close it (rejected). It never drags an interview back to "replied". */
export function nextStatus(current: string, kind: MailKind): string {
  if (current === 'offer' || current === 'rejected' || current === 'ignored') return current;
  if (kind === 'rejected') return 'rejected';
  return (RANK[kind] ?? 0) > (RANK[current] ?? 0) ? kind : current;
}
