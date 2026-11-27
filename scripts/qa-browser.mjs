// Chrome end-to-end checks + screenshots. Usage: npm run qa:browser
import puppeteer from 'puppeteer-core';
import { mkdir } from 'node:fs/promises';
import { serve } from './serve.mjs';

const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const SHOTS = new URL('../docs/screenshots/', import.meta.url).pathname;
await mkdir(SHOTS, { recursive: true });
const server = await serve(0);
const base = `http://localhost:${server.address().port}/?today=2026-11-27`;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
let pass = 0;
let fail = 0;
const check = (name, ok, extra = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? '✔' : '✘'} ${name}${extra ? ` (${extra})` : ''}`);
};

// A stand-in for Firebase AI Logic's GenerativeModel that behaves like a device WITH Gemini Nano:
// PREFER/ONLY_ON_DEVICE run "on_device", PREFER_IN_CLOUD runs "in_cloud". It records every prompt.
const HARNESS = () => {
  window.__prompts = [];
  window.BILLSHIELD_MODEL_FACTORY = (mode, task) => ({
    async generateContent(req) {
      const text = typeof req === 'string' ? req : req.contents[0].parts[0].text;
      const source = mode === 'prefer_in_cloud' || mode === 'only_in_cloud' ? 'in_cloud' : 'on_device';
      window.__prompts.push({ mode, task, source, text });
      const out = task === 'findNames' ? '{"names":["Maria Lopez"]}' : task === 'explain' ? '• [NAME_1], you were charged twice for one CT scan.' : 'Dear Billing Office,\nI am [NAME_1] (account [ACCOUNT_1]) and I dispute this bill.\nSincerely,\n[NAME_1]';
      return { response: { text: () => out, inferenceSource: source } };
    },
  });
};

async function open(page, { harness = false, width = 1280, height = 900 } = {}) {
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  if (harness) await page.evaluateOnNewDocument(HARNESS);
  await page.goto(base, { waitUntil: 'networkidle0' });
  await page.waitForSelector('body[data-ready="1"]');
  return errors;
}
async function runSample(page, id) {
  await page.click(`.sample[data-sample="${id}"]`);
  await page.evaluate(() => delete document.body.dataset.audited);
  await page.click('#run');
  await page.waitForSelector('body[data-audited="1"]');
}
const text = (page, sel) => page.$eval(sel, (e) => e.textContent);

// 1. Local tier, no Firebase config.
{
  const page = await browser.newPage();
  const errors = await open(page);
  check('page title', (await page.title()).startsWith('BillShield'));
  check('cloud chip shows not configured', /not configured/.test(await text(page, '#chip-cloud')));
  check('device chip reports Prompt API state', /Gemini Nano: (available|unavailable|downloadable|downloading|unsupported)/.test(await text(page, '#chip-device')));
  check('3 sample bills offered', (await page.$$('.sample')).length === 3);
  await page.screenshot({ path: `${SHOTS}01-start.png` });
  await runSample(page, 'er-oon');
  check('ER: savings $4,640.60', (await text(page, '#savings')) === '$4,640.60');
  const rules = await page.$$eval('.finding', (els) => els.map((e) => e.dataset.rule));
  check('ER: duplicate + surprise bill findings', rules.includes('DUPLICATE_CHARGE') && rules.includes('NSA_SURPRISE_BALANCE_BILL'), rules.join(','));
  const red = await text(page, '#redacted');
  check('ER: redacted view has no name/DOB/member ID', !/Maria|Lopez|04\/17\/1988|XKH448812309/.test(red));
  check('ER: identifiers counted', /\d+ identifiers replaced/.test(await text(page, '#phi-count')));
  const ledger = await page.$$eval('#ledger tbody tr', (rs) => rs.map((r) => r.dataset.source));
  check('ledger has 3 AI steps, all local without a model', ledger.length === 3 && ledger.every((s) => s === 'local'));
  check('ledger shows 0 identifiers sent', (await page.$$eval('td.zero', (t) => t.map((x) => x.textContent))).every((v) => v === '0'));
  const letter = await page.$eval('#letter', (e) => e.value);
  check('letter restored locally with real name + account', letter.includes('Maria Lopez') && letter.includes('RE-0099213'));
  check('explanation rendered', (await text(page, '#explain')).length > 50);
  check('source badge says local rules', /Local rules/.test(await text(page, '#explain-src')));
  await page.screenshot({ path: `${SHOTS}02-er-results.png`, fullPage: true });

  await runSample(page, 'selfpay-gfe');
  check('Self-pay: GFE finding $1,329.00', (await text(page, '.finding[data-rule="NSA_GOOD_FAITH_ESTIMATE"] .amt')) === '$1,329.00');
  check('Self-pay: deadline 2027-01-18 (52 days left)', (await text(page, '#deadline')) === '2027-01-18 (52 days left)');
  await page.screenshot({ path: `${SHOTS}03-gfe-dispute.png` });
  await runSample(page, 'lab-math');
  check('Lab: balance mismatch $50.00', (await text(page, '#savings')) === '$50.00');
  check('no console errors (local tier)', errors.length === 0, errors.join(' | '));
  await page.close();
}

// 2. Hybrid routing with a Gemini-Nano-capable device (harness).
{
  const page = await browser.newPage();
  const errors = await open(page, { harness: true });
  await runSample(page, 'er-oon');
  const prompts = await page.evaluate(() => window.__prompts);
  const byTask = Object.fromEntries(prompts.map((p) => [p.task, p]));
  check('names sweep ran ONLY_ON_DEVICE on raw bill', byTask.findNames.mode === 'only_on_device' && byTask.findNames.text.includes('Maria Lopez'));
  check('explanation PREFER_ON_DEVICE → on_device', byTask.explain.mode === 'prefer_on_device' && byTask.explain.source === 'on_device');
  check('letter PREFER_IN_CLOUD → in_cloud', byTask.letter.mode === 'prefer_in_cloud' && byTask.letter.source === 'in_cloud');
  const leaked = prompts.filter((p) => p.mode !== 'only_on_device').some((p) => /Maria|Lopez|04\/17\/1988|XKH448812309|RE-0099213|2214 Maple|555-0182|example\.com/.test(p.text));
  check('zero identifiers in any cloud-eligible prompt', !leaked);
  const sources = await page.$$eval('#ledger tbody tr', (rs) => rs.map((r) => r.dataset.source));
  check('ledger shows on_device, on_device, in_cloud', sources.join(',') === 'on_device,on_device,in_cloud', sources.join(','));
  check('explain badge on-device', /On-device/.test(await text(page, '#explain-src')));
  check('letter badge cloud', /Cloud/.test(await text(page, '#letter-src')));
  const letter = await page.$eval('#letter', (e) => e.value);
  check('cloud letter tokens restored on device', letter.includes('Maria Lopez') && letter.includes('RE-0099213') && !/\[NAME_1\]/.test(letter));
  await page.screenshot({ path: `${SHOTS}04-hybrid-routing-test-harness.png`, fullPage: true });

  // Long bill → explanation moves to the cloud.
  const longBill = (await page.evaluate(() => document.querySelector('#bill').value)) + '\n' + 'Note: itemized supply list attached. '.repeat(200);
  await page.$eval('#bill', (e, v) => (e.value = v), longBill);
  await page.evaluate(() => { window.__prompts = []; delete document.body.dataset.audited; });
  await page.click('#run');
  await page.waitForSelector('body[data-audited="1"]');
  const p2 = await page.evaluate(() => window.__prompts);
  check('long bill: explanation switches to PREFER_IN_CLOUD', p2.find((p) => p.task === 'explain').mode === 'prefer_in_cloud');
  check('no console errors (hybrid)', errors.length === 0, errors.join(' | '));
  await page.close();
}

// 3. Mobile layout.
{
  const page = await browser.newPage();
  const errors = await open(page, { width: 390, height: 844 });
  await runSample(page, 'er-oon');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('mobile: no horizontal overflow', !overflow);
  await page.screenshot({ path: `${SHOTS}05-mobile.png` });
  check('no console errors (mobile)', errors.length === 0, errors.join(' | '));
  await page.close();
}

await browser.close();
server.close();
console.log(`\n${pass}/${pass + fail} browser checks passed`);
process.exit(fail ? 1 : 0);
