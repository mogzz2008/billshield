// Hybrid inference router: decides, per task, whether a prompt may run on-device, in the cloud, or both,
// and enforces the PHI firewall before any cloud-capable request is made.
import { isClean } from './redact.js';

export const MODES = {
  PREFER_ON_DEVICE: 'prefer_on_device',
  ONLY_ON_DEVICE: 'only_on_device',
  PREFER_IN_CLOUD: 'prefer_in_cloud',
  ONLY_IN_CLOUD: 'only_in_cloud',
};

export const DEFAULT_POLICY = {
  onDeviceMaxChars: 6000, // bigger redacted bills go to the cloud first
  cloudModel: 'gemini-3.5-flash-lite',
  letterMode: MODES.PREFER_IN_CLOUD,
};

export const TASKS = {
  // Reads the RAW bill (contains PHI) to catch names the regex firewall missed. Never allowed in the cloud.
  findNames: { label: 'Find hidden names (raw bill)', rawPhi: true, mode: MODES.ONLY_ON_DEVICE },
  // Plain-language explanation of the audit. Redacted input only.
  explain: { label: 'Explain my bill', rawPhi: false, mode: MODES.PREFER_ON_DEVICE },
  // Dispute letter. Redacted input only; names are restored locally afterwards.
  letter: { label: 'Draft dispute letter', rawPhi: false, mode: MODES.PREFER_IN_CLOUD },
};

export class PhiLeakError extends Error {
  constructor(task) {
    super(`Blocked: "${task}" prompt still contains PHI and its mode allows cloud inference.`);
    this.name = 'PhiLeakError';
  }
}

export const allowsCloud = (mode) => mode !== MODES.ONLY_ON_DEVICE;

/** Pick the inference mode for a task given prompt size and the Remote Config policy. */
export function chooseMode(taskName, { chars = 0, policy = DEFAULT_POLICY } = {}) {
  const task = TASKS[taskName];
  if (!task) throw new Error(`Unknown task ${taskName}`);
  if (task.rawPhi) return MODES.ONLY_ON_DEVICE;
  if (taskName === 'letter') return policy.letterMode || task.mode;
  if (chars > (policy.onDeviceMaxChars ?? DEFAULT_POLICY.onDeviceMaxChars)) return MODES.PREFER_IN_CLOUD;
  return task.mode;
}

/** Throws PhiLeakError if a cloud-capable prompt still contains any known PHI value. */
export function guardPrompt(taskName, prompt, map, mode) {
  if (allowsCloud(mode) && !isClean(prompt, map)) throw new PhiLeakError(taskName);
}

/**
 * Run one task through the hybrid model, logging where it ran.
 * @param {object} p
 * @param {keyof TASKS} p.task
 * @param {string} p.prompt
 * @param {Record<string,string>} p.map PHI token map (stays local)
 * @param {(mode:string, task:string) => ({generateContent:Function}|null)} p.factory
 * @param {object} [p.policy]
 * @param {Array} [p.ledger]
 * @param {() => string} p.fallback deterministic local result
 * @param {object} [p.generationConfig]
 */
export async function runTask({ task, prompt, map, factory, policy = DEFAULT_POLICY, ledger = [], fallback, generationConfig }) {
  const mode = chooseMode(task, { chars: prompt.length, policy });
  guardPrompt(task, prompt, map, mode);
  const started = Date.now();
  const entry = {
    task,
    label: TASKS[task].label,
    mode,
    chars: prompt.length,
    phiValuesInPrompt: allowsCloud(mode) ? 0 : Object.keys(map || {}).length,
    phiLeftDevice: false,
    source: 'local',
    ms: 0,
    error: null,
  };
  let text = null;
  const model = factory ? factory(mode, task) : null;
  if (model) {
    try {
      const request = generationConfig
        ? { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }
        : prompt;
      const result = await model.generateContent(request);
      text = result.response.text();
      entry.source = result.response.inferenceSource || (mode === MODES.ONLY_ON_DEVICE ? 'on_device' : 'in_cloud');
    } catch (err) {
      entry.error = String(err?.message || err).slice(0, 160);
    }
  }
  if (text == null || !String(text).trim()) {
    text = fallback ? fallback() : '';
    entry.source = 'local';
  }
  entry.ms = Date.now() - started;
  ledger.push(entry);
  return { text, entry };
}
