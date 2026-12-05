// Dashboard streaming client guards (v4.4.1). Static checks on public/dashboard/dash.js: no browser needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../public/dashboard/dash.js', import.meta.url), 'utf8');
const stream = js.slice(js.indexOf('const chatStream'), js.indexOf('const ask = async'));

test('dashboard stream: a started stream is never replayed through /chat (that would run the tools twice)', () => {
  assert.ok(stream.length > 200, 'chatStream found');
  assert.match(stream, /started = true/);
  assert.match(stream, /if \(started\) throw/);
  assert.ok(stream.indexOf('if (started) throw') < stream.indexOf("api('/chat',"), 'the guard comes before the /chat fallback');
});

test('dashboard stream: handles CRLF event separators', () => {
  assert.match(stream, /replace\(\/\\r\\n\/g/);
});

test('dashboard status line: Jarvis gets masculine Hindi, every other AI keeps the feminine form', () => {
  assert.match(js, /activeAI === 'jarvis' \? 'raha hoon' : 'rahi hoon'/);
  const at = js.indexOf('const TOOL_SAY'); const toolSay = js.slice(at, js.indexOf('\n', at));
  assert.ok(!toolSay.includes('rahi hoon'), 'TOOL_SAY uses the {r} placeholder, not a hard-coded feminine verb');
  assert.match(toolSay, /\{r\}/);
});

test('dashboard voice: /tts is called with the active AI as X-Kira-Persona', () => {
  const at = js.indexOf("api('/tts'");
  assert.ok(at > 0); assert.match(js.slice(at, at + 220), /'x-kira-persona': activeAI/);
});
