export function decodeB64Url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function headerMap(headers: { name: string; value: string }[] | undefined): Record<string, string> {
  const m: Record<string, string> = {};
  for (const h of headers ?? []) m[h.name.toLowerCase()] = h.value;
  return m;
}

function stripHtml(h: string): string {
  return h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}

/** Prefer text/plain; fall back to stripped text/html. Walks nested multipart. */
export function extractBody(payload: any): string {
  let plain = '', html = '';
  const walk = (p: any) => {
    if (!p) return;
    if (p.mimeType === 'text/plain' && p.body?.data && !plain) plain = decodeB64Url(p.body.data);
    else if (p.mimeType === 'text/html' && p.body?.data && !html) html = decodeB64Url(p.body.data);
    for (const c of p.parts ?? []) walk(c);
  };
  walk(payload);
  return (plain || stripHtml(html)).replace(/\s+\n/g, '\n').trim();
}
