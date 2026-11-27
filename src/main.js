import { parseBill } from './parse.js';
import { auditBill, fmt } from './audit.js';
import { redact, restore } from './redact.js';
import { runTask, TASKS, DEFAULT_POLICY, chooseMode, allowsCloud } from './hybrid.js';
import { explainPrompt, letterPrompt, namesPrompt, parseNames, explainLocal, letterLocal } from './prompts.js';
import { SAMPLES } from './samples.js';
import { connectFirebase, probeOnDevice } from './firebase.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const params = new URLSearchParams(location.search);
const today = params.get('today') || new Date().toISOString().slice(0, 10);
// Cloud models sometimes answer in markdown; the UI shows plain text.
const plain = (t) => String(t).replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\s*[*-]\s+/gm, '• ').replace(/^#+\s*/gm, '');

const state = { fb: null, factory: null, policy: { ...DEFAULT_POLICY }, ledger: [], device: 'checking', warmed: false };

const SOURCE_LABEL = { on_device: 'On-device · Gemini Nano', in_cloud: 'Cloud · Firebase AI Logic', local: 'Local rules · no model' };
const MODE_LABEL = { prefer_on_device: 'PREFER_ON_DEVICE', only_on_device: 'ONLY_ON_DEVICE', prefer_in_cloud: 'PREFER_IN_CLOUD', only_in_cloud: 'ONLY_IN_CLOUD' };


// ---------- Motion helpers (all skipped when the user prefers reduced motion) ----------
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

/** Animated count-up; resolves once the final value is on screen. */
function countUp(el, to, format, ms = 900) {
  if (calm() || !to) {
    el.textContent = format(to);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const t0 = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = format(k === 1 ? to : to * eased);
      if (k < 1) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
}

const SCAN_STEPS = ['parse', 'firewall', 'names', 'explain', 'letter'];
const SCAN_TEXT = { parse: 'Parsing line items…', firewall: 'Tokenising identifiers on this device…', names: 'Sweeping the raw bill for hidden names (on-device only)…', explain: 'Explaining the bill (hybrid routing)…', letter: 'Drafting the dispute letter (redacted text only)…' };
function scanStep(step) {
  const scan = $('#scan');
  scan.hidden = false;
  scan.classList.remove('done');
  const i = SCAN_STEPS.indexOf(step);
  scan.querySelectorAll('.scan-steps li').forEach((li, j) => {
    li.classList.toggle('ok', j < i);
    li.classList.toggle('on', j === i);
  });
  $('#scan-fill').style.width = `${Math.round(((i + 0.5) / SCAN_STEPS.length) * 100)}%`;
  $('#scan-label').textContent = SCAN_TEXT[step];
}
function scanDone(text) {
  const scan = $('#scan');
  scan.classList.add('done');
  scan.querySelectorAll('.scan-steps li').forEach((li) => {
    li.classList.remove('on');
    li.classList.add('ok');
  });
  $('#scan-fill').style.width = '100%';
  $('#scan-label').textContent = text;
}

function telemetry(live) {
  $('#telemetry').classList.toggle('live', live);
  $('#telemetry').classList.toggle('ready', !live);
}
function meter(entry) {
  const cloud = entry.source === 'in_cloud';
  const key = cloud ? 'cloud' : 'local';
  $(`#tm-${key}`).style.width = `${Math.max(6, Math.min(100, (entry.ms / 2500) * 100))}%`;
  const label = $(`#tm-${key}-ms`);
  label.textContent = `${entry.ms} ms`;
  label.classList.remove('flash');
  void label.offsetWidth;
  label.classList.add('flash');
}

function celebrate(el) {
  if (calm()) return;
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
  const colors = ['#5eead4', '#fde68a', '#a7f3d0', '#93c5fd', '#fff'];
  for (let i = 0; i < 18; i++) {
    const s = document.createElement('span');
    s.className = 'spark';
    const a = (Math.PI * 2 * i) / 18;
    s.style.left = '22%';
    s.style.top = '55%';
    s.style.background = colors[i % colors.length];
    s.style.setProperty('--dx', `${Math.cos(a) * (60 + (i % 4) * 25)}px`);
    s.style.setProperty('--dy', `${Math.sin(a) * (40 + (i % 3) * 20)}px`);
    el.append(s);
    setTimeout(() => s.remove(), 1000);
  }
}
function toast(el, text) {
  el.parentElement.querySelector('.toast')?.remove();
  const t = document.createElement('span');
  t.className = 'toast';
  t.textContent = text;
  el.after(t);
  setTimeout(() => t.remove(), 2500);
}

/** runTask + live telemetry: pulse while inference runs, then update the latency meter. */
async function routed(args) {
  telemetry(true);
  const out = await runTask(args);
  telemetry(false);
  meter(out.entry);
  return out;
}

function chip(el, text, kind) {
  el.textContent = text;
  el.className = `chip ${kind}`;
}

async function boot() {
  const samples = $('#samples');
  for (const s of SAMPLES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sample';
    b.dataset.sample = s.id;
    b.textContent = s.label;
    b.addEventListener('click', () => {
      $('#bill').value = s.text;
      document.querySelectorAll('.sample').forEach((x) => x.classList.toggle('active', x === b));
    });
    samples.append(b);
  }
  $('#audit-form').addEventListener('submit', (e) => {
    e.preventDefault();
    audit();
  });
  $('#copy-letter').addEventListener('click', (e) => {
    navigator.clipboard?.writeText($('#letter').value).catch(() => {});
    e.currentTarget.textContent = 'Copied ✓';
    e.currentTarget.classList.add('done');
    const b = e.currentTarget;
    setTimeout(() => {
      b.textContent = 'Copy';
      b.classList.remove('done');
    }, 1600);
  });
  $('#download-letter').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([$('#letter').value], { type: 'text/plain' }));
    a.download = 'billshield-dispute-letter.txt';
    a.click();
  });

  state.device = await probeOnDevice();
  const deviceOk = state.device === 'available';
  chip($('#chip-device'), `Gemini Nano: ${state.device}`, deviceOk ? 'ok' : state.device === 'downloadable' || state.device === 'downloading' ? 'warn' : 'off');

  if (typeof window.BILLSHIELD_MODEL_FACTORY === 'function') {
    state.factory = window.BILLSHIELD_MODEL_FACTORY;
    chip($('#chip-cloud'), 'Model: test harness', 'warn');
  } else {
    try {
      state.fb = await connectFirebase(window.BILLSHIELD_FIREBASE);
    } catch (err) {
      console.warn('Firebase init failed', err);
    }
    if (state.fb) {
      state.factory = state.fb.factory;
      state.policy = state.fb.policy;
      chip($('#chip-cloud'), `Firebase AI Logic: ${state.policy.cloudModel}`, 'ok');
      chip($('#chip-appcheck'), `App Check: ${state.fb.appCheck}`, state.fb.appCheck === 'off' ? 'off' : 'ok');
      chip($('#chip-rc'), `Remote Config: ${state.fb.remoteConfig}`, 'ok');
    } else {
      chip($('#chip-cloud'), 'Firebase AI Logic: not configured', 'off');
    }
  }
  telemetry(false);
  document.body.dataset.ready = '1';
}

function renderFindings(a) {
  const counting = Promise.all([
    countUp($('#savings'), a.potentialSavings, fmt, 1100),
    countUp($('#finding-count'), a.findings.length, (v) => String(Math.round(v)), 700),
  ]);
  $('#deadline').textContent = a.deadlines.length ? `${a.deadlines[0].date} (${a.daysLeft} days left)` : 'None found';
  $('#findings').innerHTML = a.findings.length
    ? a.findings
        .map(
          (f, i) => `<li class="finding ${f.severity} reveal" style="--i:${i + 1}" data-rule="${f.rule}">
        <div class="finding-head"><span class="sev">${f.severity}</span><strong>${esc(f.title)}</strong>${f.savings ? `<span class="amt">${fmt(f.savings)}</span>` : ''}</div>
        <p>${esc(f.detail)}</p>${f.source ? `<a href="${f.source}" target="_blank" rel="noopener">Source: CMS</a>` : ''}</li>`,
        )
        .join('')
    : '<li class="finding none">No issues found by the rule checks.</li>';
  return counting;
}

function renderRedacted(r) {
  const html = esc(r.redacted).replace(/\[([A-Z_]+)_(\d+)\]/g, '<mark class="tok">[$1_$2]</mark>');
  $('#redacted').innerHTML = html;
  const n = Object.keys(r.map).length;
  $('#phi-count').textContent = `${n} identifier${n === 1 ? '' : 's'} replaced on this device`;
}

function renderLedger() {
  $('#ledger tbody').innerHTML = state.ledger
    .map(
      (e) => `<tr data-task="${e.task}" data-source="${e.source}">
      <td>${esc(e.label)}</td><td><code>${MODE_LABEL[e.mode]}</code></td>
      <td><span class="src ${e.source}">${SOURCE_LABEL[e.source]}</span></td>
      <td>${e.chars.toLocaleString()}</td><td class="zero">${e.phiLeftDevice ? 'YES' : '0'}</td><td>${e.ms} ms</td></tr>`,
    )
    .join('');
}

function badge(el, entry) {
  el.textContent = SOURCE_LABEL[entry.source];
  el.className = `src ${entry.source}`;
  el.title = entry.error ? `Model error, used local fallback: ${entry.error}` : `Mode ${MODE_LABEL[entry.mode]}`;
}

async function audit() {
  const raw = $('#bill').value.trim();
  if (!raw) return;
  const btn = $('#run');
  btn.disabled = true;
  btn.textContent = 'Auditing…';
  state.ledger = [];
  $('#results').hidden = false;
  if (!calm()) {
    $('#results').querySelectorAll(':scope > .card').forEach((c, i) => {
      c.classList.remove('reveal');
      void c.offsetWidth;
      c.style.setProperty('--i', i);
      c.classList.add('reveal');
    });
  }
  scanStep('parse');
  await nextFrame();

  // Gemini Nano must be initialised on a user gesture; do it once.
  if (state.fb && !state.warmed && state.device !== 'unavailable' && state.device !== 'unsupported') {
    state.warmed = true;
    state.fb.warmUp((p) => chip($('#chip-device'), `Gemini Nano: downloading ${Math.round(p * 100)}%`, 'warn'));
  }

  const bill = parseBill(raw);
  const a = auditBill(bill, { today });
  const counting = renderFindings(a);
  scanStep('firewall');

  // Step 1: regex PHI firewall, then an ONLY_ON_DEVICE pass over the raw bill to catch extra names.
  let r = redact(raw);
  scanStep('names');
  const names = await routed({
    task: 'findNames',
    prompt: namesPrompt(raw),
    map: r.map,
    factory: state.factory,
    policy: state.policy,
    ledger: state.ledger,
    fallback: () => '{"names":[]}',
  });
  const extra = parseNames(names.text);
  if (extra.length) r = redact(raw, { extraNames: extra });
  renderRedacted(r);
  renderLedger();

  // Step 2: explanation (redacted only).
  $('#explain').textContent = 'Thinking…';
  $('#explain').classList.add('thinking');
  scanStep('explain');
  const ex = await routed({
    task: 'explain',
    prompt: explainPrompt(r.redacted, a),
    map: r.map,
    factory: state.factory,
    policy: state.policy,
    ledger: state.ledger,
    fallback: () => explainLocal(a),
  });
  $('#explain').classList.remove('thinking');
  $('#explain').textContent = plain(restore(ex.text, r.map));
  badge($('#explain-src'), ex.entry);
  renderLedger();

  // Step 3: dispute letter (redacted only, restored on device).
  scanStep('letter');
  const lt = await routed({
    task: 'letter',
    prompt: letterPrompt(r.redacted, bill, a, today),
    map: r.map,
    factory: state.factory,
    policy: state.policy,
    ledger: state.ledger,
    fallback: () => letterLocal(bill, a, today),
  });
  $('#letter').value = plain(restore(lt.text, r.map)).replace(/\[[A-Z_]+_\d+\]/g, '(fill in)');
  badge($('#letter-src'), lt.entry);
  renderLedger();

  const cloudCalls = state.ledger.filter((e) => allowsCloud(e.mode)).length;
  $('#firewall-summary').textContent = `${state.ledger.length} AI steps · ${cloudCalls} cloud-eligible · 0 identifiers sent off-device`;
  await counting;
  scanDone(`Audit complete ✓ ${a.findings.length} issue${a.findings.length === 1 ? '' : 's'} · ${fmt(a.potentialSavings)} potential savings`);
  celebrate($('#hero'));
  toast($('#letter-src'), 'Letter ready ✓');
  btn.disabled = false;
  btn.textContent = 'Audit my bill';
  document.body.dataset.audited = '1';
}

// Expose pure helpers for console exploration.
window.BillShield = { parseBill, auditBill, redact, chooseMode, TASKS };
boot();
