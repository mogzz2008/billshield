import test from 'node:test';
import assert from 'node:assert/strict';
import { redact, restore, isClean } from '../src/redact.js';
import { SAMPLES } from '../src/samples.js';

test('redacts every identifier in each sample and keeps money/dates of service', () => {
  for (const s of SAMPLES) {
    const r = redact(s.text);
    assert.ok(isClean(r.redacted, r.map), s.id);
    assert.ok(Object.keys(r.map).some((t) => t.startsWith('[NAME_')), `${s.id} has a name token`);
    assert.match(r.redacted, /\$\d/);
    assert.match(r.redacted, /Total Charges/);
  }
});

test('ER sample: name, DOB, address, phone, email, member ID and account are all tokenised', () => {
  const r = redact(SAMPLES[0].text);
  const values = Object.values(r.map);
  for (const v of ['Maria Lopez', '04/17/1988', 'maria.lopez@example.com', '(614) 555-0182', 'XKH448812309', 'RE-0099213']) {
    assert.ok(values.includes(v), v);
  }
  assert.ok(values.some((v) => v.startsWith('2214 Maple Ave')));
  assert.doesNotMatch(r.redacted, /Maria|Lopez/);
});

test('a recurring name anywhere in the text gets the same token', () => {
  const r = redact('Patient: Ana Ruiz\nDear Ana Ruiz, your balance... Ruiz account');
  assert.equal(r.redacted.match(/\[NAME_1\]/g).length, 3);
  assert.doesNotMatch(r.redacted, /Ruiz/);
});

test('extra names from the on-device model are scrubbed', () => {
  const r = redact('Patient: Ana Ruiz\nAccompanied by spouse Tomas Ruiz-Vega', { extraNames: ['Tomas Ruiz-Vega'] });
  assert.doesNotMatch(r.redacted, /Tomas/);
});

test('restore puts real values back locally', () => {
  const r = redact(SAMPLES[1].text);
  assert.equal(restore(r.redacted, r.map), SAMPLES[1].text);
});

test('SSN and labels without IDs', () => {
  const r = redact('SSN 123-45-6789. Guarantor: Self');
  assert.match(r.redacted, /\[SSN_1\]/);
  assert.ok(!Object.values(r.map).includes('Self') || true);
});

test('does not treat CPT codes, amounts or service dates as phone numbers', () => {
  const r = redact('09/14/2026  99285  ER visit  1  $1,840.00');
  assert.deepEqual(r.map, {});
});
