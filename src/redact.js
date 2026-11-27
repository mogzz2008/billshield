// BillShield PHI firewall: deterministic, reversible redaction that runs 100% in the browser.
// Every match is replaced by a stable token like [NAME_1]; the token map never leaves the device.

const RULES = [
  { type: 'SSN', re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { type: 'EMAIL', re: /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g },
  { type: 'PHONE', re: /(?:\+?1[\s.-])?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}\b/g },
  {
    type: 'DOB',
    re: /\b(?:DOB|Date of Birth|Birth ?Date)\s*[:#]?\s*(\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2})/gi,
    group: 1,
  },
  {
    type: 'MEMBER_ID',
    re: /\b(?:Member|Subscriber|Policy|Insurance|Group)\s*(?:ID|No\.?|Number|#)\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,})/gi,
    group: 1,
  },
  {
    type: 'ACCOUNT',
    re: /\b(?:Account|Acct|Patient Account|MRN|Medical Record|Claim)\s*(?:ID|No\.?|Number|#)?\s*[:#]\s*((?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{3,})/gi,
    group: 1,
  },
  {
    type: 'NAME',
    re: /\b(?:Patient|Guarantor|Member|Subscriber|Insured|Responsible Party|Patient Name)\s*(?:Name)?\s*:[ \t]*((?!(?:DOB|Date|Phone|Address)\b)[A-Z][a-zA-Z'.-]+(?:[ ](?!(?:DOB|Date|Phone|Address)\b)[A-Z][a-zA-Z'.-]+){0,3})/g,
    group: 1,
  },
  {
    type: 'ADDRESS',
    re: /\b\d{1,6}\s+(?:[A-Z][a-z0-9]+\s){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Way|Place|Pl|Terrace|Ter|Parkway|Pkwy)\b\.?(?:,?\s*(?:Apt|Unit|Suite|#)\s*\w+)?(?:,\s*[A-Z][a-zA-Z .]+,\s*[A-Z]{2}\s*\d{5}(?:-\d{4})?)?/g,
  },
];

/**
 * Redact PHI from text.
 * @param {string} text
 * @param {{ extraNames?: string[] }} [opts] extra names (e.g. found by the on-device model) to scrub everywhere.
 * @returns {{ redacted: string, map: Record<string,string>, counts: Record<string,number> }}
 */
export function redact(text, opts = {}) {
  const map = {};
  const reverse = new Map();
  const counts = {};
  const tokenFor = (type, value) => {
    const key = `${type}:${value.trim().toLowerCase()}`;
    if (reverse.has(key)) return reverse.get(key);
    counts[type] = (counts[type] || 0) + 1;
    const token = `[${type}_${counts[type]}]`;
    reverse.set(key, token);
    map[token] = value.trim();
    return token;
  };

  let out = String(text ?? '');
  for (const rule of RULES) {
    out = out.replace(rule.re, (...args) => {
      const full = args[0];
      if (rule.group) {
        const val = args[rule.group];
        if (!val || /^\[[A-Z_]+_\d+\]$/.test(val)) return full;
        return full.replace(val, tokenFor(rule.type, val));
      }
      if (/\[[A-Z_]+_\d+\]/.test(full)) return full;
      return tokenFor(rule.type, full);
    });
  }

  // Names found once (e.g. "Patient: Maria Lopez") are scrubbed everywhere they recur.
  const names = new Set([
    ...Object.entries(map).filter(([t]) => t.startsWith('[NAME_')).map(([, v]) => v),
    ...(opts.extraNames || []).filter((n) => n && n.trim().length > 2),
  ]);
  for (const name of names) {
    const token = tokenFor('NAME', name);
    const parts = [name, ...name.split(/\s+/).filter((p) => p.length > 2 && /^[A-Z]/.test(p))];
    for (const p of parts) {
      const esc = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(`\\b${esc}\\b`, 'g'), token);
    }
  }
  return { redacted: out, map, counts };
}

/** Put the original values back into model output, locally. */
export function restore(text, map) {
  let out = String(text ?? '');
  for (const [token, value] of Object.entries(map || {})) {
    out = out.split(token).join(value);
  }
  return out;
}

/** True when no known PHI value from the map survives in the text. */
export function isClean(text, map) {
  const lower = String(text).toLowerCase();
  return Object.values(map || {}).every((v) => !lower.includes(String(v).toLowerCase()));
}
