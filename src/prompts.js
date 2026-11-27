// Prompt builders (redacted input only) and deterministic local fallbacks.
import { fmt } from './audit.js';

export function findingsBullets(audit) {
  return audit.findings.map((f) => `- [${f.severity}] ${f.title}: ${f.detail}`).join('\n') || '- No problems found by the rule checks.';
}

export function explainPrompt(redactedBill, audit) {
  return `You are a patient advocate. Explain this medical bill to the patient in plain English (8th-grade reading level).
Use at most 6 short bullet points, each starting with "• ". Plain text only: no markdown, no asterisks.
Mention what each problem means and the single most important next step.
Do not invent facts or numbers. Keep placeholders like [NAME_1] exactly as written.

BILL (identifiers redacted):
${redactedBill}

RULE-CHECK FINDINGS:
${findingsBullets(audit)}
Potential savings: ${fmt(audit.potentialSavings)}`;
}

export function letterPrompt(redactedBill, bill, audit, today) {
  return `Write a firm, polite billing dispute letter from the patient to ${bill.provider || 'the provider'}'s billing office.${today ? `\nDate the letter ${today}.` : ''}
Rules: keep placeholders like [NAME_1], [ACCOUNT_1], [ADDRESS_1] exactly as written (they are filled in later on the patient's device).
Reference each finding below with the amounts, request a corrected itemized bill, and ask that the account be put on hold (no collections) while it is reviewed.
Cite the No Surprises Act only where a finding says so. Under 300 words. Plain text, no markdown.

BILL (identifiers redacted):
${redactedBill}

FINDINGS:
${findingsBullets(audit)}`;
}

export function namesPrompt(rawBill) {
  return `List every person's full name that appears in this medical bill (patients, guarantors, family members). Do not list companies, doctors' practices or facilities.
Return JSON only, like {"names":["First Last"]}.

${rawBill}`;
}

export const NAMES_SCHEMA = {
  type: 'object',
  properties: { names: { type: 'array', items: { type: 'string' } } },
  required: ['names'],
};

export function parseNames(text) {
  try {
    const json = JSON.parse(String(text).replace(/^```(?:json)?|```$/g, '').trim());
    return Array.isArray(json.names) ? json.names.filter((n) => typeof n === 'string') : [];
  } catch {
    return [];
  }
}

export function explainLocal(audit) {
  if (!audit.findings.length) return '• The rule checks found no duplicate charges, math errors or No Surprises Act issues.\n• Still ask for an itemized bill if you do not recognise a charge.';
  const lines = audit.findings.map((f) => `• ${f.title}. ${f.detail}`);
  lines.push(`• Together these could lower what you owe by up to ${fmt(audit.potentialSavings)}. Do not pay the disputed amount until the provider answers in writing.`);
  return lines.join('\n');
}

export function letterLocal(bill, audit, today) {
  const items = audit.findings.map((f, i) => `${i + 1}. ${f.title}. ${f.detail}`).join('\n');
  return `[NAME_1]
[ADDRESS_1]

${today}

Billing Office, ${bill.provider || 'Provider'}
Re: Account [ACCOUNT_1], statement dated ${bill.statementDate || '(date)'}

To whom it may concern,

I am writing to dispute the balance on the statement above. After reviewing the charges, I found the following problems:

${items || '1. I need an itemized statement to verify the charges.'}

Please send me a corrected, itemized bill and place this account on hold, with no collection activity, while you review this dispute. I am prepared to pay any amount I correctly owe once the errors are fixed.

Please respond in writing within 30 days.

Sincerely,
[NAME_1]`;
}
