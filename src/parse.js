// Deterministic medical-bill parser. Works on pasted statement text (no AI needed).

const MONEY = String.raw`\(?-?\$?\s?\d{1,3}(?:,\d{3})*(?:\.\d{2})\)?`;
const DATE = String.raw`\d{1,2}\/\d{1,2}\/\d{2,4}`;

export function money(str) {
  if (str == null) return null;
  const s = String(str).trim();
  const neg = /^\(.*\)$/.test(s) || s.includes('-');
  const n = Number(s.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(n)) return null;
  return Math.round((neg ? -n : n) * 100) / 100;
}

export function parseDate(str) {
  if (!str) return null;
  const m = String(str).match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return null;
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  const d = new Date(Date.UTC(y, Number(m[1]) - 1, Number(m[2])));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

const LINE_RE = new RegExp(
  String.raw`^\s*(${DATE})\s+(?:([A-Z]?\d{4}[A-Z0-9]?|[A-Z]\d{4})\s+)?(.+?)\s+(?:(\d{1,3})\s+)?(${MONEY})\s*$`,
);

function findAmount(text, labels) {
  for (const label of labels) {
    const re = new RegExp(String.raw`${label}\s*[:\-]?\s*(${MONEY})`, 'i');
    const m = text.match(re);
    if (m) return money(m[1]);
  }
  return null;
}

function findDate(text, labels) {
  for (const label of labels) {
    const re = new RegExp(String.raw`${label}\s*[:\-]?\s*(${DATE})`, 'i');
    const m = text.match(re);
    if (m) return parseDate(m[1]);
  }
  return null;
}

/**
 * Parse statement text into structured data.
 * @param {string} text
 */
export function parseBill(text) {
  const src = String(text ?? '');
  const lines = [];
  for (const raw of src.split(/\r?\n/)) {
    if (/total|balance|paid|adjust|amount due|estimate/i.test(raw)) continue;
    const m = raw.match(LINE_RE);
    if (!m) continue;
    lines.push({
      date: parseDate(m[1]),
      code: m[2] || null,
      description: m[3].replace(/\s{2,}/g, ' ').trim(),
      units: m[4] ? Number(m[4]) : 1,
      amount: money(m[5]),
    });
  }
  const totals = {
    charges: findAmount(src, ['Total Charges', 'Total Billed', 'Gross Charges']),
    insurancePaid: findAmount(src, ['Insurance Paid', 'Plan Paid', 'Insurance Payments?']),
    adjustments: findAmount(src, ['Adjustments?', 'Contractual Adjustment', 'Discounts?']),
    patientPaid: findAmount(src, ['Patient Payments?', 'You Paid', 'Payments Received']),
    balance: findAmount(src, ['Amount Due', 'Patient Balance', 'Balance Due', 'Patient Responsibility']),
    goodFaithEstimate: findAmount(src, ['Good Faith Estimate(?: total)?', 'GFE(?: total)?']),
    inNetworkCostShare: findAmount(src, ['In-Network Cost[- ]Sharing', 'In-Network Coinsurance']),
  };
  const flags = {
    selfPay: /self[- ]pay|uninsured|no insurance/i.test(src),
    emergency: /emergency|\bER\b|\bED\b/i.test(src),
    outOfNetwork: /out[- ]of[- ]network|non[- ]participating|\bOON\b/i.test(src),
    itemized: lines.length > 0,
  };
  return {
    provider: (src.match(/^\s*(?:Provider|Facility|From)\s*:\s*(.+)$/im) || [])[1]?.trim() || null,
    statementDate: findDate(src, ['Statement Date', 'Bill Date', 'Date Billed']),
    lines,
    totals,
    flags,
  };
}
