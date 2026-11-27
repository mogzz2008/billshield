// Firebase wiring: App, App Check, Remote Config and Firebase AI Logic hybrid models.
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode } from 'firebase/ai';
import { getRemoteConfig, fetchAndActivate, getValue } from 'firebase/remote-config';
import { DEFAULT_POLICY, MODES } from './hybrid.js';
import { NAMES_SCHEMA } from './prompts.js';

const MODE_MAP = {
  [MODES.PREFER_ON_DEVICE]: InferenceMode.PREFER_ON_DEVICE,
  [MODES.ONLY_ON_DEVICE]: InferenceMode.ONLY_ON_DEVICE,
  [MODES.PREFER_IN_CLOUD]: InferenceMode.PREFER_IN_CLOUD,
  [MODES.ONLY_IN_CLOUD]: InferenceMode.ONLY_IN_CLOUD,
};

/** Probe Chrome's built-in Prompt API (Gemini Nano) without Firebase. */
export async function probeOnDevice() {
  try {
    if (!('LanguageModel' in globalThis)) return 'unsupported';
    const timeout = new Promise((r) => setTimeout(() => r('unavailable'), 2000));
    return await Promise.race([globalThis.LanguageModel.availability(), timeout]);
  } catch {
    return 'unavailable';
  }
}

/**
 * Connect to Firebase. Returns null when no config is present (the app then runs its local tier only).
 * @param {object|null} cfg window.BILLSHIELD_FIREBASE ({ firebaseConfig, appCheck: { recaptchaV3SiteKey | recaptchaEnterpriseSiteKey | debugToken } })
 */
export async function connectFirebase(cfg) {
  if (!cfg?.firebaseConfig?.apiKey) return null;
  const app = initializeApp(cfg.firebaseConfig);
  const ac = cfg.appCheck || {};
  if (ac.debugToken) globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN = ac.debugToken;
  let appCheck = 'off';
  if (ac.recaptchaEnterpriseSiteKey) {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(ac.recaptchaEnterpriseSiteKey), isTokenAutoRefreshEnabled: true });
    appCheck = 'reCAPTCHA Enterprise';
  } else if (ac.recaptchaV3SiteKey || ac.debugToken) {
    initializeAppCheck(app, { provider: new ReCaptchaV3Provider(ac.recaptchaV3SiteKey || 'debug'), isTokenAutoRefreshEnabled: true });
    appCheck = ac.debugToken ? 'debug token' : 'reCAPTCHA v3';
  }

  // Remote Config lets us retune the hybrid policy (size threshold, cloud model, letter mode) without a redeploy.
  const policy = { ...DEFAULT_POLICY };
  let remoteConfig = 'defaults';
  try {
    const rc = getRemoteConfig(app);
    rc.settings.minimumFetchIntervalMillis = 10 * 60 * 1000;
    rc.defaultConfig = {
      on_device_max_chars: DEFAULT_POLICY.onDeviceMaxChars,
      cloud_model: DEFAULT_POLICY.cloudModel,
      letter_mode: DEFAULT_POLICY.letterMode,
    };
    await Promise.race([fetchAndActivate(rc), new Promise((r) => setTimeout(r, 2500))]);
    policy.onDeviceMaxChars = getValue(rc, 'on_device_max_chars').asNumber() || DEFAULT_POLICY.onDeviceMaxChars;
    policy.cloudModel = getValue(rc, 'cloud_model').asString() || DEFAULT_POLICY.cloudModel;
    const lm = getValue(rc, 'letter_mode').asString();
    if (Object.values(MODES).includes(lm)) policy.letterMode = lm;
    remoteConfig = getValue(rc, 'cloud_model').getSource();
  } catch {
    /* Remote Config is optional */
  }

  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const cache = new Map();
  const factory = (mode, task) => {
    const key = `${mode}:${task}`;
    if (!cache.has(key)) {
      const params = {
        mode: MODE_MAP[mode],
        inCloudParams: { model: policy.cloudModel, generationConfig: { temperature: 0.3 } },
      };
      if (task === 'findNames') {
        params.onDeviceParams = {
          createOptions: { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] },
          promptOptions: { responseConstraint: NAMES_SCHEMA },
        };
      }
      cache.set(key, getGenerativeModel(ai, params));
    }
    return cache.get(key);
  };

  /** Must run on a user gesture: starts/finishes the Gemini Nano download if the device supports it. */
  const warmUp = (onProgress) =>
    factory(MODES.PREFER_ON_DEVICE, 'explain')
      .initializeDeviceModel?.(onProgress)
      ?.catch(() => {});

  return { app, factory, policy, appCheck, remoteConfig, warmUp };
}
