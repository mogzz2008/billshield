// Records the narrated demo: real Chrome screencast of the app + edge-tts narration, muxed with ffmpeg.
// Usage: node scripts/record-demo.mjs  (needs video-src/out/s*.mp3 from video-src/tts.py)
import puppeteer from 'puppeteer-core';
import { readFile } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { serve } from './serve.mjs';

const OUT = new URL('../video-src/out/', import.meta.url).pathname;
const DOCS = new URL('../docs/', import.meta.url).pathname;
const dur = JSON.parse(await readFile(`${OUT}durations.json`, 'utf8'));
const server = await serve(0);
const base = `http://localhost:${server.address().port}/?today=2026-11-27`;
// Real-time capture: a private 1280x720 X display, kiosk Chrome, ffmpeg x11grab.
const DISPLAY = ':97';
const xvfb = spawn('Xvfb', [DISPLAY, '-screen', '0', '1280x720x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1200));
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: false,
  env: { ...process.env, DISPLAY },
  args: ['--no-sandbox', '--kiosk', '--window-position=0,0', '--window-size=1280,720', '--hide-scrollbars', '--no-first-run', '--disable-infobars', '--noerrdialogs', '--disable-session-crashed-bubble', '--test-type'],
  defaultViewport: null,
  ignoreDefaultArgs: ['--enable-automation'],
});
const page = (await browser.pages())[0] || (await browser.newPage());
await page.goto(base, { waitUntil: 'networkidle0' });
await page.waitForSelector('body[data-ready="1"]');
await page.mouse.move(1279, 719);
await new Promise((r) => setTimeout(r, 800));

const ff = spawn('ffmpeg', ['-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', '1280x720', '-framerate', '30', '-i', `${DISPLAY}.0`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '16', '-pix_fmt', 'yuv420p', `${OUT}screen.mp4`], { stdio: ['pipe', 'ignore', 'ignore'] });
await new Promise((r) => setTimeout(r, 700));
const t0 = Date.now();
const starts = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scrollTo = (sel, offset = 70) =>
  page.evaluate(
    (s, o) => {
      const el = typeof s === 'number' ? null : document.querySelector(s);
      const top = el ? el.getBoundingClientRect().top + window.scrollY - o : s;
      window.scrollTo({ top, behavior: 'smooth' });
    },
    sel,
    offset,
  );
const highlight = (sel) =>
  page.evaluate((s) => {
    document.querySelectorAll('.demo-hl').forEach((e) => {
      e.classList.remove('demo-hl');
      e.style.boxShadow = '';
    });
    const el = document.querySelector(s);
    if (el) {
      el.classList.add('demo-hl');
      el.style.transition = 'box-shadow .3s';
      el.style.boxShadow = '0 0 0 4px rgba(20,184,166,.55)';
    }
  }, sel);
const unhighlight = () => page.evaluate(() => document.querySelectorAll('[style*="box-shadow"]').forEach((e) => (e.style.boxShadow = '')));
async function scene(id, fn) {
  starts[id] = (Date.now() - t0) / 1000;
  const end = Date.now() + (dur[id] + 0.7) * 1000;
  await fn();
  const left = end - Date.now();
  if (left > 0) await sleep(left);
}
async function audit(sample) {
  await page.click(`.sample[data-sample="${sample}"]`);
  await page.mouse.move(1279, 719);
  await sleep(700);
  await page.evaluate(() => delete document.body.dataset.audited);
  await page.click('#run');
  await page.mouse.move(1279, 719);
  await page.waitForSelector('body[data-audited="1"]');
}

await scene('s1', async () => {
  await sleep(6000);
  await highlight('.tag');
  await sleep(5000);
  await unhighlight();
});
await scene('s2', async () => {
  await highlight('.chips');
  await sleep(7000);
  await unhighlight();
  await highlight('.how');
  await sleep(6000);
  await unhighlight();
});
await scene('s3', async () => {
  await audit('er-oon');
  await sleep(1500);
  await scrollTo('.hero', 20);
  await sleep(2500);
  await highlight('.finding[data-rule="DUPLICATE_CHARGE"]');
  await sleep(3500);
  await highlight('.finding[data-rule="NSA_SURPRISE_BALANCE_BILL"]');
  await sleep(5000);
  await highlight('.hero');
  await sleep(2000);
  await unhighlight();
});
await scene('s4', async () => {
  await scrollTo('#redacted', 120);
  await sleep(1200);
  await highlight('#redacted');
  await sleep(8000);
  await unhighlight();
});
await scene('s5', async () => {
  await scrollTo('#explain', 110);
  await sleep(2500);
  await scrollTo('#letter', 110);
  await sleep(1000);
  await highlight('#letter');
  await sleep(3000);
  await unhighlight();
});
await scene('s6', async () => {
  await scrollTo('#ledger', 120);
  await sleep(1200);
  await highlight('#ledger');
  await sleep(6000);
  await highlight('#firewall-summary');
  await sleep(2000);
  await unhighlight();
});
await scene('s7', async () => {
  await scrollTo(0);
  await sleep(800);
  await audit('selfpay-gfe');
  await sleep(1000);
  await scrollTo('.hero', 20);
  await sleep(1500);
  await highlight('.finding[data-rule="NSA_GOOD_FAITH_ESTIMATE"]');
  await sleep(4000);
  await highlight('.hero');
  await sleep(3000);
  await unhighlight();
});
await scene('s8', async () => {
  // Same app, with the automated test harness that simulates a Gemini Nano-capable device.
  await page.evaluateOnNewDocument(() => {
    window.BILLSHIELD_MODEL_FACTORY = (mode, task) => ({
      async generateContent() {
        const source = mode === 'prefer_in_cloud' || mode === 'only_in_cloud' ? 'in_cloud' : 'on_device';
        const out = task === 'findNames' ? '{"names":["Maria Lopez"]}' : task === 'explain'
          ? '• [NAME_1], the CT scan of your abdomen was billed twice ($2,310 each).\n• Because this was emergency care, the No Surprises Act limits you to your in-network share ($250).\n• Next step: send the dispute letter and do not pay the disputed amount yet.'
          : 'Dear Billing Office,\n\nI am writing about account [ACCOUNT_1] for [NAME_1]. The CT abdomen and pelvis (74177) on 09/14/2026 appears twice, and as emergency care from an out-of-network group, the No Surprises Act limits my cost to in-network cost-sharing of $250.00. Please send a corrected itemized bill and hold the account from collections while you review.\n\nSincerely,\n[NAME_1]';
        await new Promise((r) => setTimeout(r, 400));
        return { response: { text: () => out, inferenceSource: source } };
      },
    });
  });
  await page.goto(base, { waitUntil: 'networkidle0' });
  await page.waitForSelector('body[data-ready="1"]');
  await page.mouse.move(1279, 719);
  await highlight('#chip-cloud');
  await sleep(1500);
  await unhighlight();
  await audit('er-oon');
  await sleep(500);
  await scrollTo('#ledger', 120);
  await sleep(1200);
  await highlight('#ledger');
  await sleep(8000);
  await unhighlight();
  await scrollTo('#explain', 110);
  await sleep(1000);
  await highlight('#explain-src');
  await sleep(2000);
  await highlight('#letter-src');
  await sleep(2000);
  await unhighlight();
});
await scene('s9', async () => {
  await scrollTo('#ledger', 120);
  await sleep(9000);
  await scrollTo(0);
});
await sleep(800);
ff.stdin.write('q');
await new Promise((r) => ff.on('exit', r));
await browser.close();
xvfb.kill();
server.close();
const total = (Date.now() - t0) / 1000;
console.log('scene starts', starts, 'total', total);

// Build narration track aligned to scene starts, then mux to 1280x720 H.264/AAC.
const ids = Object.keys(starts);
const inputs = ids.flatMap((id) => ['-i', `${OUT}${id}.mp3`]);
const delays = ids.map((id, i) => `[${i}:a]adelay=${Math.round(starts[id] * 1000)}|${Math.round(starts[id] * 1000)}[a${i}]`).join(';');
const mix = `${delays};${ids.map((_, i) => `[a${i}]`).join('')}amix=inputs=${ids.length}:normalize=0,apad[aout]`;
execFileSync('ffmpeg', ['-y', ...inputs, '-filter_complex', mix, '-map', '[aout]', '-t', String(total), `${OUT}narration.wav`], { stdio: 'ignore' });
execFileSync('ffmpeg', ['-y', '-i', `${OUT}screen.mp4`, '-i', `${OUT}narration.wav`, '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', `${DOCS}billshield-demo.mp4`], { stdio: 'ignore' });
console.log('wrote docs/billshield-demo.mp4');
