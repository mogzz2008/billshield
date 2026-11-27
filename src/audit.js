// Rule-based bill audit grounded in public consumer-protection rules (No Surprises Act, 45 CFR 149 & 45 CFR 147.210).

const EM_ER = /^9928[1-5]$/;
const DAY = 86400000;

const round = (n) => Math.round(n * 100) / 100;
export const fmt = (n) =>
  (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  return new Date(d.getTime() + days * DAY).toISOString().slice(0, 10);
}

/**
 * Audit a parsed bill.
 * @param {ReturnType<import('./parse.js').parseBill>} bill
 * @param {{ today?: string }} [opts]
 */
export function auditBill(bill, opts = {}) {
  const findings = [];
  const { lines, totals, flags } = bill;
  const today = opts.today || new Date().toISOString().slice(0, 10);

  // 1. Exact duplicate charges (same date, code, description and amount).
  const seen = new Map();
  for (const l of lines) {
    const key = [l.date, l.code, l.description.toLowerCase(), l.amount].join('|');
    if (seen.has(key)) {
      findings.push({
        id: `dup-${findings.length}`,
        rule: 'DUPLICATE_CHARGE',
        severity: 'high',
        title: `Duplicate charge: ${l.description}${l.code ? ` (${l.code})` : ''}`,
        detail: `Billed twice on ${l.date} for ${fmt(l.amount)}. Ask the provider to remove the duplicate line.`,
        savings: l.amount,
      });
    } else seen.set(key, l);
  }

  // 2. More than one ER evaluation & management visit on the same day.
  const erByDay = {};
  for (const l of lines) if (l.code && EM_ER.test(l.code)) erByDay[l.date] = (erByDay[l.date] || 0) + l.units;
  for (const [date, n] of Object.entries(erByDay)) {
    if (n > 1) {
      findings.push({
        id: `er-units-${date}`,
        rule: 'ER_VISIT_UNITS',
        severity: 'medium',
        title: `${n} emergency visit levels billed on ${date}`,
        detail: 'An emergency department visit is normally billed once per day. Ask for the medical-record justification.',
        savings: 0,
      });
    }
  }

  // 3. Line items don't add up to the stated total.
  const lineSum = round(lines.reduce((s, l) => s + (l.amount || 0), 0));
  if (lines.length && totals.charges != null && Math.abs(lineSum - totals.charges) > 0.5) {
    const diff = round(totals.charges - lineSum);
    findings.push({
      id: 'math-total',
      rule: 'TOTAL_MISMATCH',
      severity: diff > 0 ? 'high' : 'low',
      title: `Line items add to ${fmt(lineSum)}, but total charges say ${fmt(totals.charges)}`,
      detail: `A ${fmt(Math.abs(diff))} gap. Request an itemized statement that reconciles to the total.`,
      savings: diff > 0 ? diff : 0,
    });
  }

  // 4. Balance arithmetic.
  if (totals.charges != null && totals.balance != null) {
    const expected = round(
      totals.charges - (totals.insurancePaid || 0) - (totals.adjustments || 0) - (totals.patientPaid || 0),
    );
    if (Math.abs(expected - totals.balance) > 0.5) {
      const diff = round(totals.balance - expected);
      findings.push({
        id: 'math-balance',
        rule: 'BALANCE_MISMATCH',
        severity: diff > 0 ? 'high' : 'low',
        title: `Balance should be ${fmt(expected)}, not ${fmt(totals.balance)}`,
        detail: 'Charges minus insurance payments, adjustments and your payments do not equal the amount due.',
        savings: diff > 0 ? diff : 0,
      });
    }
  }

  // 5. No Surprises Act: self-pay bill at least $400 over the Good Faith Estimate.
  const billed = totals.charges ?? lineSum;
  if (flags.selfPay && totals.goodFaithEstimate != null && billed - totals.goodFaithEstimate >= 400) {
    const deadline = bill.statementDate ? addDays(bill.statementDate, 120) : null;
    findings.push({
      id: 'nsa-gfe',
      rule: 'NSA_GOOD_FAITH_ESTIMATE',
      severity: 'high',
      title: `Billed ${fmt(billed - totals.goodFaithEstimate)} over your Good Faith Estimate`,
      detail:
        'Under the No Surprises Act, uninsured/self-pay patients billed $400 or more above their Good Faith Estimate can start the federal patient-provider dispute resolution process' +
        (deadline ? ` (within 120 days of the bill, by ${deadline}).` : ' within 120 days of receiving the bill.'),
      savings: round(billed - totals.goodFaithEstimate),
      deadline,
      source: 'https://www.cms.gov/medical-bill-rights/help/dispute-a-bill',
    });
  }

  // 6. No Surprises Act: balance billing for out-of-network emergency care.
  if (flags.emergency && flags.outOfNetwork && !flags.selfPay && totals.balance != null) {
    const allowed = totals.inNetworkCostShare;
    const excess = allowed != null ? round(totals.balance - allowed) : null;
    if (excess == null || excess > 0.5) {
      findings.push({
        id: 'nsa-er',
        rule: 'NSA_SURPRISE_BALANCE_BILL',
        severity: 'high',
        title: 'Possible surprise balance bill for out-of-network emergency care',
        detail:
          'The No Surprises Act bans balance billing for emergency services: you should owe no more than your in-network cost-sharing' +
          (allowed != null ? ` (${fmt(allowed)}).` : '.') +
          ' Ask the provider to correct the bill, or call the No Surprises Help Desk at 1-800-985-3059.',
        savings: excess ?? 0,
        source: 'https://www.cms.gov/medical-bill-rights/know-your-rights/rules-that-protect-you',
      });
    }
  }

  // 7. Summary bill without items.
  if (!lines.length && totals.balance != null) {
    findings.push({
      id: 'itemize',
      rule: 'REQUEST_ITEMIZED',
      severity: 'medium',
      title: 'No itemized charges on this statement',
      detail: 'You have the right to ask for an itemized bill. Do this before paying so every charge can be checked.',
      savings: 0,
    });
  }

  const order = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);

  const deadlines = findings.filter((f) => f.deadline).map((f) => ({ rule: f.rule, date: f.deadline }));
  const daysLeft = deadlines.length
    ? Math.round((Date.parse(deadlines[0].date) - Date.parse(today)) / DAY)
    : null;
  // Savings overlap when a surprise-bill finding caps what you owe; never claim more than the balance.
  const others = findings.filter((f) => f.rule !== 'NSA_SURPRISE_BALANCE_BILL').reduce((s, f) => s + (f.savings || 0), 0);
  const nsa = findings.find((f) => f.rule === 'NSA_SURPRISE_BALANCE_BILL');
  let potentialSavings = round(nsa ? Math.max(nsa.savings || 0, others) : others);
  if (totals.balance != null) potentialSavings = Math.min(potentialSavings, totals.balance);
  return { findings, lineSum, billed, potentialSavings, deadlines, daysLeft };
}
