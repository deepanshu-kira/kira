// Pure helpers to build a Gmail reply. No I/O, unit-tested.

const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

export function utf8b64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export const b64url = (s: string) => utf8b64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** First valid e-mail address in a From/Reply-To header, or null. */
export function emailOf(header: string): string | null {
  const m = /<([^<>\s]+@[^<>\s]+)>/.exec(header) ?? /([^\s<>",;]+@[^\s<>",;]+)/.exec(header);
  const a = m?.[1] ?? '';
  return /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(a) ? a : null;
}

const encHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${utf8b64(s)}?=`);

export function buildReplyRaw(o: { to: string; subject: string; body: string; inReplyTo?: string; references?: string }): string {
  const subject = clean(o.subject);
  const lines = [
    `To: ${clean(o.to)}`,
    `Subject: ${encHeader(/^re:/i.test(subject) ? subject : `Re: ${subject}`)}`,
    ...(o.inReplyTo ? [`In-Reply-To: ${clean(o.inReplyTo)}`] : []),
    ...(o.inReplyTo ? [`References: ${clean(`${o.references ?? ''} ${o.inReplyTo}`)}`] : []),
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '',
    ...(utf8b64(o.body).match(/.{1,76}/g) ?? ['']),
  ];
  return lines.join('\r\n');
}

/** Strict single address (no display name, no list). Used for a NEW mail, where Boss (not the original sender) names the recipient. */
export function cleanAddress(raw: string): string | null {
  const a = String(raw ?? '').trim().replace(/^mailto:/i, '');
  return /^[^\s@<>",;()\\]{1,64}@[^\s@<>",;()\\]{1,190}\.[A-Za-z]{2,24}$/.test(a) ? a : null;
}

/** A brand-new plain-text mail (not a reply). Header values lose line breaks, so nothing can inject extra headers. */
export function buildMailRaw(o: { to: string; subject: string; body: string; cc?: string }): string {
  const lines = [
    `To: ${clean(o.to)}`,
    ...(o.cc ? [`Cc: ${clean(o.cc)}`] : []),
    `Subject: ${encHeader(clean(o.subject) || '(no subject)')}`,
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '',
    ...(utf8b64(o.body).match(/.{1,76}/g) ?? ['']),
  ];
  return lines.join('\r\n');
}
