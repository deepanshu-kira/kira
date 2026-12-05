// sherpa-onnx 2.x removed espeak-ng: Piper voices (Hindi Priyamvada) stay silent on it. The voice setup must pick a 1.x engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore (plain .mjs script, no type declarations)
import { engineTagOk } from '../scripts/setup-voice.mjs';

test('voice setup: only 1.x engines are accepted by default', () => {
  assert.equal(engineTagOk('v1.13.8', ''), true);
  assert.equal(engineTagOk('v1.12.20', ''), true);
  assert.equal(engineTagOk('v2.0.0', ''), false);
  assert.equal(engineTagOk('v2.0.3', ''), false);
});

test('voice setup: KIRA_ENGINE_TAG picks exactly that tag', () => {
  assert.equal(engineTagOk('v1.13.8', 'v1.13.8'), true);
  assert.equal(engineTagOk('v1.12.20', 'v1.13.8'), false);
});
