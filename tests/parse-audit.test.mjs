import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBill, money, parseDate } from '../src/parse.js';
import { auditBill, addDays } from '../src/audit.js';
import { SAMPLES } from '../src/samples.js';

const TODAY = '2026-11-27';
const byId = (id) => SAMPLES.find((s) => s.id === id).text;

test('money and dates', () => {
  assert.equal(money('$1,840.00'), 1840);
  assert.equal(money('($12.50)'), -12.5);
  assert.equal(parseDate('9/8/26'), '2026-09-08');
  assert.equal(addDays('2026-09-20', 120), '2027-01-18');
});

test('parses ER statement line items, totals and flags', () => {
  const b = parseBill(byId('er-oon'));
  assert.equal(b.lines.length, 5);
  assert.deepEqual(b.lines[0], { date: '2026-09-14', code: '99285', description: 'ER visit, high complexity', units: 1, amount: 1840 });
  assert.equal(b.lines[4].code, 'J2405');
  assert.equal(b.lines[4].units, 4);
  assert.equal(b.totals.charges, 6803);
  assert.equal(b.totals.balance, 4890.6);
  assert.equal(b.totals.inNetworkCostShare, 250);
  assert.equal(b.statementDate, '2026-10-02');
  assert.equal(b.provider, 'Riverside Emergency Physicians LLC');
  assert.ok(b.flags.emergency && b.flags.outOfNetwork && !b.flags.selfPay);
});

test('ER audit: duplicate CT + surprise balance bill; savings capped at what you owe beyond in-network share', () => {
  const a = auditBill(parseBill(byId('er-oon')), { today: TODAY });
  const rules = a.findings.map((f) => f.rule);
  assert.ok(rules.includes('DUPLICATE_CHARGE'));
  assert.ok(rules.includes('NSA_SURPRISE_BALANCE_BILL'));
  assert.equal(a.findings.find((f) => f.rule === 'DUPLICATE_CHARGE').savings, 2310);
  assert.equal(a.potentialSavings, 4640.6);
  assert.ok(!rules.includes('TOTAL_MISMATCH'));
});

test('self-pay audit: Good Faith Estimate exceeded by >= $400 with 120-day deadline', () => {
  const a = auditBill(parseBill(byId('selfpay-gfe')), { today: TODAY });
  const f = a.findings.find((x) => x.rule === 'NSA_GOOD_FAITH_ESTIMATE');
  assert.ok(f);
  assert.equal(f.savings, 1329);
  assert.equal(f.deadline, '2027-01-18');
  assert.equal(a.daysLeft, 52);
});

test('GFE rule does not fire under $400 or for insured patients', () => {
  const under = byId('selfpay-gfe').replace('Total Charges: $7,429.00', 'Total Charges: $6,450.00');
  assert.ok(!auditBill(parseBill(under)).findings.some((f) => f.rule === 'NSA_GOOD_FAITH_ESTIMATE'));
  const insured = byId('selfpay-gfe').replace('Self-pay (uninsured)', 'Commercial PPO');
  assert.ok(!auditBill(parseBill(insured)).findings.some((f) => f.rule === 'NSA_GOOD_FAITH_ESTIMATE'));
});

test('lab audit: balance arithmetic error of $50', () => {
  const a = auditBill(parseBill(byId('lab-math')), { today: TODAY });
  assert.equal(a.findings.length, 1);
  assert.equal(a.findings[0].rule, 'BALANCE_MISMATCH');
  assert.equal(a.findings[0].savings, 50);
});

test('total mismatch and repeated ER visit levels', () => {
  const text = `Statement Date: 01/05/2026
01/02/2026  99284  ER visit  1  $900.00
01/02/2026  99285  ER visit  1  $1,200.00
Total Charges: $2,400.00
Amount Due: $2,400.00`;
  const rules = auditBill(parseBill(text)).findings.map((f) => f.rule);
  assert.ok(rules.includes('TOTAL_MISMATCH'));
  assert.ok(rules.includes('ER_VISIT_UNITS'));
});

test('summary bill without items asks for itemization', () => {
  const a = auditBill(parseBill('Statement Date: 01/05/2026\nAmount Due: $812.00'));
  assert.equal(a.findings[0].rule, 'REQUEST_ITEMIZED');
});

test('findings are ordered by severity', () => {
  const a = auditBill(parseBill(byId('er-oon')));
  const order = { high: 0, medium: 1, low: 2 };
  for (let i = 1; i < a.findings.length; i++) assert.ok(order[a.findings[i - 1].severity] <= order[a.findings[i].severity]);
});
