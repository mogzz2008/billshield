import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseMode, guardPrompt, runTask, PhiLeakError, MODES, DEFAULT_POLICY } from '../src/hybrid.js';
import { redact } from '../src/redact.js';
import { explainPrompt, letterPrompt, namesPrompt, parseNames, letterLocal, explainLocal } from '../src/prompts.js';
import { parseBill } from '../src/parse.js';
import { auditBill } from '../src/audit.js';
import { SAMPLES } from '../src/samples.js';

const fake = (source, text = 'ok') => ({
  calls: [],
  generateContent(req) {
    this.calls.push(req);
    return Promise.resolve({ response: { text: () => text, inferenceSource: source } });
  },
});

test('mode policy: raw PHI is ONLY_ON_DEVICE, explain prefers device, long bills and letters prefer cloud', () => {
  assert.equal(chooseMode('findNames', { chars: 99999 }), MODES.ONLY_ON_DEVICE);
  assert.equal(chooseMode('explain', { chars: 1000 }), MODES.PREFER_ON_DEVICE);
  assert.equal(chooseMode('explain', { chars: 7000 }), MODES.PREFER_IN_CLOUD);
  assert.equal(chooseMode('explain', { chars: 7000, policy: { ...DEFAULT_POLICY, onDeviceMaxChars: 9000 } }), MODES.PREFER_ON_DEVICE);
  assert.equal(chooseMode('letter', {}), MODES.PREFER_IN_CLOUD);
  assert.equal(chooseMode('letter', { policy: { ...DEFAULT_POLICY, letterMode: MODES.ONLY_ON_DEVICE } }), MODES.ONLY_ON_DEVICE);
  assert.throws(() => chooseMode('nope'));
});

test('guard blocks PHI in any cloud-eligible prompt but allows it on-device only', () => {
  const r = redact(SAMPLES[0].text);
  assert.throws(() => guardPrompt('explain', SAMPLES[0].text, r.map, MODES.PREFER_ON_DEVICE), PhiLeakError);
  assert.throws(() => guardPrompt('letter', 'Dear Maria Lopez', r.map, MODES.ONLY_IN_CLOUD), PhiLeakError);
  assert.doesNotThrow(() => guardPrompt('findNames', SAMPLES[0].text, r.map, MODES.ONLY_ON_DEVICE));
  assert.doesNotThrow(() => guardPrompt('explain', r.redacted, r.map, MODES.PREFER_ON_DEVICE));
});

test('every generated cloud-eligible prompt is clean for all samples', () => {
  for (const s of SAMPLES) {
    const r = redact(s.text);
    const bill = parseBill(s.text);
    const a = auditBill(bill);
    assert.doesNotThrow(() => guardPrompt('explain', explainPrompt(r.redacted, a), r.map, MODES.PREFER_ON_DEVICE));
    assert.doesNotThrow(() => guardPrompt('letter', letterPrompt(r.redacted, bill, a), r.map, MODES.PREFER_IN_CLOUD));
  }
});

test('runTask records inferenceSource from Firebase AI Logic and logs zero identifiers sent', async () => {
  const ledger = [];
  const r = redact(SAMPLES[0].text);
  const model = fake('in_cloud', 'letter text');
  const modes = [];
  const out = await runTask({ task: 'letter', prompt: 'Dear [NAME_1]', map: r.map, factory: (m) => (modes.push(m), model), ledger });
  assert.equal(out.text, 'letter text');
  assert.equal(out.entry.source, 'in_cloud');
  assert.deepEqual(modes, [MODES.PREFER_IN_CLOUD]);
  assert.equal(ledger[0].phiLeftDevice, false);
  assert.equal(ledger[0].phiValuesInPrompt, 0);
});

test('on-device result is labelled on_device', async () => {
  const out = await runTask({ task: 'explain', prompt: 'short', map: {}, factory: () => fake('on_device', 'hi') });
  assert.equal(out.entry.source, 'on_device');
});

test('falls back to local template when no model or the model errors', async () => {
  const none = await runTask({ task: 'explain', prompt: 'x', map: {}, factory: null, fallback: () => 'local' });
  assert.equal(none.text, 'local');
  assert.equal(none.entry.source, 'local');
  const broken = { generateContent: () => Promise.reject(new Error('model unavailable')) };
  const err = await runTask({ task: 'explain', prompt: 'x', map: {}, factory: () => broken, fallback: () => 'local' });
  assert.equal(err.entry.source, 'local');
  assert.match(err.entry.error, /unavailable/);
});

test('runTask refuses to send raw PHI through a cloud-eligible mode', async () => {
  const r = redact(SAMPLES[0].text);
  const model = fake('in_cloud');
  await assert.rejects(runTask({ task: 'explain', prompt: SAMPLES[0].text, map: r.map, factory: () => model }), PhiLeakError);
  assert.equal(model.calls.length, 0);
});

test('names prompt parsing and local templates', () => {
  assert.deepEqual(parseNames('{"names":["Ana Ruiz"]}'), ['Ana Ruiz']);
  assert.deepEqual(parseNames('```json\n{"names":["A B"]}\n```'), ['A B']);
  assert.deepEqual(parseNames('garbage'), []);
  assert.match(namesPrompt('x'), /JSON/);
  const bill = parseBill(SAMPLES[1].text);
  const a = auditBill(bill);
  assert.match(letterLocal(bill, a, '2026-11-27'), /Good Faith Estimate/);
  assert.match(explainLocal(a), /\$1,329\.00/);
});
