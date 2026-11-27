// Records the narrated demo: real-time Chrome capture of the LIVE app (real Firebase AI Logic calls),
// in-page animated title/callout overlays, edge-tts narration and a synthesised music bed ducked under the voice.
// Usage: (cd video-src && python3 music.py 200 && /workspace/tts-venv/bin/python tts.py) && node scripts/record-demo.mjs
import puppeteer from 'puppeteer-core';
import { readFile } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { serve } from './serve.mjs';

const OUT = new URL('../video-src/out/', import.meta.url).pathname;
const DOCS = new URL('../docs/', import.meta.url).pathname;
const dur = JSON.parse(await readFile(`${OUT}durations.json`, 'utf8'));
const server = await serve(0);
const live = `http://localhost:${server.address().port}/?today=2026-11-27`;
const DISPLAY = ':97';
const xvfb = spawn('Xvfb', [DISPLAY, '-screen', '0', '1280x720x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1200));
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: false,
  env: { ...process.env, DISPLAY },
  args: ['--no-sandbox', '--kiosk', '--window-position=0,0', '--window-size=1280,720', '--hide-scrollbars', '--no-first-run', '--disable-infobars', '--noerrdialogs', '--disable-session-crashed-bubble', '--test-type', '--force-device-scale-factor=1'],
  defaultViewport: null,
  ignoreDefaultArgs: ['--enable-automation'],
});
const page = (await browser.pages())[0] || (await browser.newPage());
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

// Overlay layer (titles, lower-third callouts, wipes). Lives in the page so the screencast captures it.
await page.evaluateOnNewDocument(() => {
  const css = `
  #ov-root{position:fixed;inset:0;pointer-events:none;z-index:99999;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  .ov-title{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:#fff;
    background:radial-gradient(1200px 600px at 30% 20%,#14b8a6 0%,#0f766e 35%,#0b3b4a 75%,#0f172a 100%);animation:ovIn .5s ease both}
  .ov-title.out{animation:ovOut .45s ease forwards}
  .ov-title .logo{width:84px;height:84px;animation:ovPop .7s cubic-bezier(.2,1.5,.4,1) both}
  .ov-title h1{margin:0;font-size:68px;letter-spacing:-.03em;animation:ovUp .6s .12s cubic-bezier(.2,.8,.2,1) both}
  .ov-title p{margin:0;font-size:24px;opacity:.92;animation:ovUp .6s .25s cubic-bezier(.2,.8,.2,1) both}
  .ov-title .tags{display:flex;gap:10px;margin-top:8px;animation:ovUp .6s .4s cubic-bezier(.2,.8,.2,1) both}
  .ov-title .tags span{font-size:15px;padding:6px 14px;border-radius:999px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.3)}
  .ov-call{position:absolute;left:28px;bottom:26px;display:flex;align-items:stretch;max-width:640px;border-radius:14px;overflow:hidden;
    background:rgba(15,23,42,.92);color:#fff;box-shadow:0 18px 40px rgba(2,6,23,.45);animation:ovSlide .45s cubic-bezier(.2,.9,.2,1) both}
  .ov-call.out{animation:ovSlideOut .3s ease forwards}
  .ov-call .bar{width:8px;background:linear-gradient(#5eead4,#2563eb)}
  .ov-call .num{display:flex;align-items:center;justify-content:center;min-width:54px;font-size:26px;font-weight:800;color:#5eead4;background:rgba(94,234,212,.1)}
  .ov-call .txt{padding:12px 18px 12px 14px}
  .ov-call b{display:block;font-size:21px;letter-spacing:-.01em}
  .ov-call small{display:block;font-size:14.5px;color:#cbd5e1;margin-top:2px}
  .ov-wipe{position:absolute;inset:0;background:linear-gradient(100deg,transparent 0%,rgba(20,184,166,.55) 45%,rgba(37,99,235,.55) 55%,transparent 100%);
    transform:translateX(-110%);animation:ovWipe .55s ease-in-out forwards}
  @keyframes ovIn{from{opacity:0}to{opacity:1}} @keyframes ovOut{to{opacity:0;transform:scale(1.04)}}
  @keyframes ovPop{from{transform:scale(.3) rotate(-20deg);opacity:0}to{transform:none;opacity:1}}
  @keyframes ovUp{from{transform:translateY(22px);opacity:0}to{transform:none;opacity:1}}
  @keyframes ovSlide{from{transform:translateX(-120%)}to{transform:none}} @keyframes ovSlideOut{to{transform:translateX(-120%);opacity:0}}
  @keyframes ovWipe{to{transform:translateX(110%)}}`;
  const LOGO = '<svg class="logo" viewBox="0 0 32 32"><path d="M16 2 4 7v8c0 7 5 12.5 12 15 7-2.5 12-8 12-15V7z" fill="#fff"/><path d="m11 16 4 4 7-8" stroke="#0f766e" stroke-width="3" fill="none"/></svg>';
  const root = () => {
    let r = document.getElementById('ov-root');
    if (!r) {
      const st = document.createElement('style');
      st.textContent = css;
      document.head.append(st);
      r = document.createElement('div');
      r.id = 'ov-root';
      document.body.append(r);
    }
    return r;
  };
  window.__ov = {
    title(h, p, tags = []) {
      root().insertAdjacentHTML('beforeend', `<div class="ov-title">${LOGO}<h1>${h}</h1><p>${p}</p><div class="tags">${tags.map((t) => `<span>${t}</span>`).join('')}</div></div>`);
    },
    untitle() {
      root().querySelectorAll('.ov-title').forEach((e) => { e.classList.add('out'); setTimeout(() => e.remove(), 500); });
    },
    call(n, b, s) {
      this.uncall();
      root().insertAdjacentHTML('beforeend', `<div class="ov-call"><div class="bar"></div><div class="num">${n}</div><div class="txt"><b>${b}</b><small>${s}</small></div></div>`);
    },
    uncall() {
      root().querySelectorAll('.ov-call').forEach((e) => { e.classList.add('out'); setTimeout(() => e.remove(), 320); });
    },
    wipe() {
      const w = document.createElement('div');
      w.className = 'ov-wipe';
      root().append(w);
      setTimeout(() => w.remove(), 600);
    },
  };
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ov = (fn, ...a) => page.evaluate((f, args) => window.__ov[f](...args), fn, a);
const go = async (url) => {
  await page.goto(url, { waitUntil: 'networkidle0' });
  await page.waitForSelector('body[data-ready="1"]');
  await page.mouse.move(1279, 719);
};
const scrollTo = (sel, offset = 70) =>
  page.evaluate((s, o) => {
    const el = typeof s === 'number' ? null : document.querySelector(s);
    window.scrollTo({ top: el ? el.getBoundingClientRect().top + window.scrollY - o : s, behavior: 'smooth' });
  }, sel, offset);
const highlight = (sel) =>
  page.evaluate((s) => {
    document.querySelectorAll('.demo-hl').forEach((e) => { e.classList.remove('demo-hl'); e.style.boxShadow = ''; });
    const el = document.querySelector(s);
    if (el) { el.classList.add('demo-hl'); el.style.transition = 'box-shadow .25s'; el.style.boxShadow = '0 0 0 4px rgba(37,99,235,.55), 0 0 28px rgba(20,184,166,.45)'; }
  }, sel);
const unhighlight = () => page.evaluate(() => document.querySelectorAll('.demo-hl').forEach((e) => { e.classList.remove('demo-hl'); e.style.boxShadow = ''; }));
async function clickRun(sample) {
  await page.click(`.sample[data-sample="${sample}"]`);
  await page.mouse.move(1279, 719);
  await sleep(350);
  await page.evaluate(() => delete document.body.dataset.audited);
  await page.click('#run');
  await page.mouse.move(1279, 719);
}
const audited = () => page.waitForSelector('body[data-audited="1"]', { timeout: 90000 });

await go(live);
await ov('title', 'BillShield', 'Your medical bill, audited. Your health data stays home.', ['Firebase AI Logic', 'Gemini 3.5 Flash Lite', 'Gemini Nano', 'Hybrid inference']);
await sleep(900);

const ff = spawn('ffmpeg', ['-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', '1280x720', '-framerate', '30', '-i', `${DISPLAY}.0`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-pix_fmt', 'yuv420p', `${OUT}screen.mp4`], { stdio: ['pipe', 'ignore', 'ignore'] });
await sleep(700);
const t0 = Date.now();
const starts = {};
const GAP = 350;
async function scene(id, fn) {
  starts[id] = (Date.now() - t0) / 1000;
  const end = Date.now() + dur[id] * 1000 + GAP;
  await fn();
  const left = end - Date.now();
  if (left > 0) await sleep(left);
}

await scene('s1', async () => {
  await sleep(6200);
  await ov('untitle');
  await sleep(600);
  await highlight('.tag');
});
await scene('s2', async () => {
  await unhighlight();
  await ov('call', 'B', 'Live Firebase AI Logic', 'gemini-3.5-flash-lite · hybrid routing + latency telemetry');
  await highlight('#chip-cloud');
  await sleep(3800);
  await highlight('#telemetry');
  await sleep(4200);
  await highlight('#chip-device');
});
await scene('s3', async () => {
  await unhighlight();
  await ov('call', 'C', '5-step scan + savings count-up', 'Parse → PHI firewall → Name sweep → Explain → Letter');
  await clickRun('er-oon');
  await highlight('#scan');
  await sleep(1200);
  await highlight('#hero');
  await audited();
  await unhighlight();
  await scrollTo('.hero', 20);
  await sleep(700);
  await highlight('.finding[data-rule="DUPLICATE_CHARGE"]');
  await sleep(2600);
  await highlight('.finding[data-rule="NSA_SURPRISE_BALANCE_BILL"]');
  await sleep(2600);
  await highlight('#hero');
});
await scene('s4', async () => {
  await unhighlight();
  await ov('wipe');
  await ov('call', 'A', 'On-device PHI firewall', 'Identifiers tokenised locally · 0 sent to the cloud');
  await scrollTo('#redacted', 120);
  await sleep(700);
  await highlight('#redacted');
  await sleep(4500);
  await highlight('#phi-count');
});
await scene('s5', async () => {
  await unhighlight();
  await ov('call', 'D', 'Live Gemini dispute letter', 'Redacted prompt → Firebase AI Logic → names restored on device');
  await scrollTo('#explain', 110);
  await sleep(700);
  await highlight('#explain-src');
  await sleep(3200);
  await scrollTo('#letter', 110);
  await sleep(600);
  await highlight('#letter-src');
  await sleep(2600);
  await highlight('#letter');
  await page.evaluate(() => { const l = document.querySelector('#letter'); l.scrollTo({ top: 260, behavior: 'smooth' }); });
  await sleep(3400);
  await highlight('#copy-letter');
  await page.click('#copy-letter');
  await page.mouse.move(1279, 719);
});
await scene('s6', async () => {
  await unhighlight();
  await ov('call', '0', 'Identifiers sent off-device', 'Privacy ledger: mode · where it ran · latency · PHI sent');
  await scrollTo('#ledger', 140);
  await sleep(700);
  await highlight('#ledger');
  await sleep(3800);
  await highlight('#firewall-summary');
});
await scene('s7', async () => {
  await unhighlight();
  await ov('wipe');
  await ov('call', '$', 'No Surprises Act · Good Faith Estimate', 'Over by $1,329 → federal dispute eligible, deadline countdown');
  await scrollTo(0);
  await sleep(500);
  await clickRun('selfpay-gfe');
  await audited();
  await scrollTo('.hero', 20);
  await sleep(500);
  await highlight('.finding[data-rule="NSA_GOOD_FAITH_ESTIMATE"]');
  await sleep(2400);
  await highlight('#deadline');
});
await scene('s8', async () => {
  await ov('wipe');
  const h = await page.evaluateOnNewDocument(() => {
    window.BILLSHIELD_MODEL_FACTORY = (mode, task) => ({
      async generateContent() {
        const source = mode === 'prefer_in_cloud' || mode === 'only_in_cloud' ? 'in_cloud' : 'on_device';
        const out = task === 'findNames' ? '{"names":["Maria Lopez"]}' : task === 'explain'
          ? '• [NAME_1], the CT scan of your abdomen was billed twice ($2,310 each).\n• Emergency care: the No Surprises Act limits you to your in-network share ($250).\n• Next step: send the dispute letter and do not pay the disputed amount yet.'
          : 'Dear Billing Office,\n\nI am writing about account [ACCOUNT_1] for [NAME_1]. The CT abdomen and pelvis (74177) on 09/14/2026 appears twice. Please send a corrected itemized bill.\n\nSincerely,\n[NAME_1]';
        await new Promise((r) => setTimeout(r, task === 'letter' ? 700 : 250));
        return { response: { text: () => out, inferenceSource: source } };
      },
    });
  });
  globalThis.__harness = h.identifier;
  await go(`${live}&local=1`);
  await ov('call', 'N', 'Gemini Nano device (test harness)', 'Name sweep ONLY_ON_DEVICE · explain on-device · letter in cloud');
  await clickRun('er-oon');
  await audited();
  await scrollTo('#ledger', 140);
  await sleep(700);
  await highlight('#ledger');
});
await scene('s9', async () => {
  await unhighlight();
  await page.removeScriptToEvaluateOnNewDocument(globalThis.__harness);
  await go(`${live}&local=1`);
  await ov('call', 'E', 'Offline fallback', 'No network, no model: rule audit + redaction + template letter');
  await highlight('#chip-cloud');
  await clickRun('er-oon');
  await audited();
  await scrollTo('#ledger', 140);
  await sleep(600);
  await highlight('#ledger');
});
await scene('s10', async () => {
  await unhighlight();
  await ov('uncall');
  await ov('title', 'BillShield', '46/46 Chrome checks · 24 unit tests · 0 identifiers sent', ['Live Firebase AI Logic', 'Apache-2.0', 'mogzz2008.github.io/billshield']);
});
await sleep(1200);
ff.stdin.write('q');
await new Promise((r) => ff.on('exit', r));
await browser.close();
xvfb.kill();
server.close();
const total = (Date.now() - t0) / 1000;
console.log('scene starts', starts, 'total', total, 'console errors', errors);

// Narration aligned to scene starts, music bed ducked under the voice (sidechain), then mux to H.264/AAC.
const ids = Object.keys(starts);
const inputs = ids.flatMap((id) => ['-i', `${OUT}${id}.mp3`]);
const delays = ids.map((id, i) => `[${i}:a]adelay=${Math.round(starts[id] * 1000)}|${Math.round(starts[id] * 1000)}[a${i}]`).join(';');
const mix = `${delays};${ids.map((_, i) => `[a${i}]`).join('')}amix=inputs=${ids.length}:normalize=0,apad[aout]`;
execFileSync('ffmpeg', ['-y', ...inputs, '-filter_complex', mix, '-map', '[aout]', '-t', String(total), '-ac', '2', '-ar', '44100', `${OUT}narration.wav`], { stdio: 'ignore' });
const bed =
  `[0:a]volume=1.0,asplit=2[v1][v2];` +
  `[1:a]atrim=0:${total},afade=t=out:st=${Math.max(0, total - 3)}:d=3,volume=0.18[m];` +
  `[m][v1]sidechaincompress=threshold=0.012:ratio=8:attack=12:release=500:makeup=1[duck];` +
  `[v2][duck]amix=inputs=2:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=11[final]`;
execFileSync('ffmpeg', ['-y', '-i', `${OUT}narration.wav`, '-i', `${OUT}music.wav`, '-filter_complex', bed, '-map', '[final]', '-ar', '48000', `${OUT}mix.wav`], { stdio: 'ignore' });
execFileSync('ffmpeg', ['-y', '-i', `${OUT}screen.mp4`, '-i', `${OUT}mix.wav`, '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-tune', 'stillimage', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', `${DOCS}billshield-demo.mp4`], { stdio: 'ignore' });
console.log('wrote docs/billshield-demo.mp4');
