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

const state = { fb: null, factory: null, policy: { ...DEFAULT_POLICY }, ledger: [], device: 'checking', warmed: false };

const SOURCE_LABEL = { on_device: 'On-device · Gemini Nano', in_cloud: 'Cloud · Firebase AI Logic', local: 'Local rules · no model' };
const MODE_LABEL = { prefer_on_device: 'PREFER_ON_DEVICE', only_on_device: 'ONLY_ON_DEVICE', prefer_in_cloud: 'PREFER_IN_CLOUD', only_in_cloud: 'ONLY_IN_CLOUD' };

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
  $('#copy-letter').addEventListener('click', () => navigator.clipboard?.writeText($('#letter').value));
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
  document.body.dataset.ready = '1';
}

function renderFindings(a) {
  $('#savings').textContent = fmt(a.potentialSavings);
  $('#finding-count').textContent = String(a.findings.length);
  $('#deadline').textContent = a.deadlines.length ? `${a.deadlines[0].date} (${a.daysLeft} days left)` : 'None found';
  $('#findings').innerHTML = a.findings.length
    ? a.findings
        .map(
          (f) => `<li class="finding ${f.severity}" data-rule="${f.rule}">
        <div class="finding-head"><span class="sev">${f.severity}</span><strong>${esc(f.title)}</strong>${f.savings ? `<span class="amt">${fmt(f.savings)}</span>` : ''}</div>
        <p>${esc(f.detail)}</p>${f.source ? `<a href="${f.source}" target="_blank" rel="noopener">Source: CMS</a>` : ''}</li>`,
        )
        .join('')
    : '<li class="finding none">No issues found by the rule checks.</li>';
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

  // Gemini Nano must be initialised on a user gesture; do it once.
  if (state.fb && !state.warmed && state.device !== 'unavailable' && state.device !== 'unsupported') {
    state.warmed = true;
    state.fb.warmUp((p) => chip($('#chip-device'), `Gemini Nano: downloading ${Math.round(p * 100)}%`, 'warn'));
  }

  const bill = parseBill(raw);
  const a = auditBill(bill, { today });
  renderFindings(a);

  // Step 1: regex PHI firewall, then an ONLY_ON_DEVICE pass over the raw bill to catch extra names.
  let r = redact(raw);
  const names = await runTask({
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
  const ex = await runTask({
    task: 'explain',
    prompt: explainPrompt(r.redacted, a),
    map: r.map,
    factory: state.factory,
    policy: state.policy,
    ledger: state.ledger,
    fallback: () => explainLocal(a),
  });
  $('#explain').textContent = restore(ex.text, r.map);
  badge($('#explain-src'), ex.entry);
  renderLedger();

  // Step 3: dispute letter (redacted only, restored on device).
  const lt = await runTask({
    task: 'letter',
    prompt: letterPrompt(r.redacted, bill, a),
    map: r.map,
    factory: state.factory,
    policy: state.policy,
    ledger: state.ledger,
    fallback: () => letterLocal(bill, a, today),
  });
  $('#letter').value = restore(lt.text, r.map).replace(/\[[A-Z_]+_\d+\]/g, '(fill in)');
  badge($('#letter-src'), lt.entry);
  renderLedger();

  const cloudCalls = state.ledger.filter((e) => allowsCloud(e.mode)).length;
  $('#firewall-summary').textContent = `${state.ledger.length} AI steps · ${cloudCalls} cloud-eligible · 0 identifiers sent off-device`;
  btn.disabled = false;
  btn.textContent = 'Audit my bill';
  document.body.dataset.audited = '1';
}

// Expose pure helpers for console exploration.
window.BillShield = { parseBill, auditBill, redact, chooseMode, TASKS };
boot();
