// Word-by-word answers (v4.9). The model replies with ONE JSON object while it is still being written. This reads the text received so
// far and returns what of "say" can already be shown, but only when the model has said it is NOT calling a tool ("tool": null), because
// a reply that comes with a tool call is thrown away and replaced by the real answer later.
// The prompt asks for "tool" first. A model that writes "say" first simply shows nothing until the end (same as before), never a wrong word.

export interface PartialReply { /** "say" text decoded so far (may end mid-word) */ say: string; /** true once the "say" string is closed */ sayDone: boolean; /** 'null' = no tool call, 'call' = a tool is requested, null = not seen yet */ tool: 'null' | 'call' | null }

/** Scan a prefix of a JSON object. Top-level keys only; everything is tolerant of a cut-off ending. */
export function partialReply(buf: string): PartialReply {
  const out: PartialReply = { say: '', sayDone: false, tool: null };
  let i = buf.indexOf('{');
  if (i < 0) return out;
  i++;
  let depth = 1;
  const skipWs = () => { while (i < buf.length && /\s/.test(buf[i])) i++; };
  // reads a JSON string starting at the opening quote; returns [text, closed]
  const readString = (): [string, boolean] => {
    let t = ''; i++; // past the opening quote
    while (i < buf.length) {
      const c = buf[i];
      if (c === '"') { i++; return [t, true]; }
      if (c === '\\') {
        if (i + 1 >= buf.length) return [t, false];
        const n = buf[i + 1];
        if (n === 'u') { if (i + 6 > buf.length) return [t, false]; const hex = buf.slice(i + 2, i + 6); t += /^[0-9a-fA-F]{4}$/.test(hex) ? String.fromCharCode(parseInt(hex, 16)) : ''; i += 6; continue; }
        t += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '' : n === 'b' || n === 'f' ? '' : n; i += 2; continue;
      }
      t += c; i++;
    }
    return [t, false];
  };
  while (i < buf.length && depth >= 1) {
    skipWs();
    if (i >= buf.length) break;
    if (buf[i] === ',') { i++; continue; }
    if (buf[i] === '}') { depth--; i++; continue; }
    if (buf[i] !== '"') break; // not a key: malformed, stop quietly
    const [key, closed] = readString();
    if (!closed) break;
    skipWs();
    if (buf[i] !== ':') break;
    i++; skipWs();
    if (i >= buf.length) break;
    if (key === 'say' && buf[i] === '"') {
      const [t, done] = readString();
      out.say = t; out.sayDone = done;
      if (!done) break;
    } else if (key === 'tool') {
      if (buf.startsWith('null', i)) { out.tool = 'null'; i += 4; }
      else if (buf[i] === '{') { out.tool = 'call'; break; }
      else if (i + 4 > buf.length && 'null'.startsWith(buf.slice(i))) break; // "nu" so far
      else break;
    } else {
      // some other value: skip a string, or stop (nested values come after the parts we need in the prompted order)
      if (buf[i] === '"') { const [, d] = readString(); if (!d) break; }
      else { const m = /^(?:-?\d[\d.eE+-]*|true|false|null)/.exec(buf.slice(i)); if (!m) break; i += m[0].length; }
    }
  }
  return out;
}

/** Turns repeated partialReply() calls into small text pieces to send. Remembers what was already sent. */
export function makeSayStreamer(send: (piece: string) => void): { feed: (buf: string) => void; sent: () => number } {
  let sent = 0;
  return {
    feed(buf) {
      const p = partialReply(buf);
      if (p.tool !== 'null') return;
      // hold back the last few characters of an open string: they could be the start of an escape that changes meaning
      const safe = p.sayDone ? p.say : p.say.slice(0, Math.max(0, p.say.length - 1));
      if (safe.length > sent) { send(safe.slice(sent)); sent = safe.length; }
    },
    sent: () => sent,
  };
}
