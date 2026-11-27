# BillShield 🛡️: a private, hybrid-AI medical bill auditor

**Your medical bill, audited. Your health data never leaves your device.**

BillShield checks a hospital or doctor bill for duplicate charges, math errors, and **No Surprises Act** violations. It explains the bill in plain English and drafts a dispute letter. It is built on **Firebase AI Logic hybrid inference**, and it treats the on-device model as a *privacy boundary*, not only as a speed or cost optimisation:

- The **raw bill** (names, birthdays, member IDs, addresses) is only ever read by **Gemini Nano on the device** (`InferenceMode.ONLY_ON_DEVICE`). That task has no cloud fallback.
- The **cloud** (`PREFER_IN_CLOUD`) only ever sees a **tokenised** copy, such as `[NAME_1]` or `[MEMBER_ID_1]`. A code-level guard throws before any cloud-eligible request that still contains a known identifier.
- Real values are restored **locally** in the model's output, so the dispute letter is ready to send.

> Built for **#BuildHybridAI 2026** (Web / Chrome platform). Live demo: **https://mogzz2008.github.io/billshield/** · MIT licensed.

![BillShield results](docs/screenshots/02-er-results.png)

## Why this matters

Medical bills are hard to read, and mistakes are common. Duplicate line items, wrong balances, and out-of-network "surprise" bills cost patients real money. Since 2022, the federal **No Surprises Act** protects patients in two ways:

- It bans balance billing for out-of-network **emergency** care. You owe only your in-network cost-sharing.
- It lets **uninsured / self-pay** patients dispute a bill that is **$400 or more above their Good Faith Estimate**, within **120 days** ([CMS](https://www.cms.gov/medical-bill-rights)).

Most people never use these rights. The obvious AI fix is "paste your bill into a chatbot", but that means handing a third party a document full of protected health information (PHI). BillShield gets the benefit of a frontier cloud model **without** sending PHI to it. When Gemini Nano is available, the private steps run free and offline.

## What it does

| Step | Runs where | Firebase AI Logic mode | Input |
|---|---|---|---|
| 1. PHI firewall | Local JS | none | raw bill → tokenised bill + local token map |
| 2. Hidden-name sweep (structured JSON output) | **Gemini Nano only** | `ONLY_ON_DEVICE` | **raw** bill |
| 3. Rule audit (duplicates, totals, balance math, ER visit units, NSA emergency balance billing, NSA Good Faith Estimate + 120-day deadline) | Local JS | none | parsed bill |
| 4. Plain-English explanation | On-device, cloud fallback | `PREFER_ON_DEVICE`. Bills over `on_device_max_chars` switch to `PREFER_IN_CLOUD` | **redacted** bill + findings |
| 5. Dispute letter | Cloud, on-device fallback | `PREFER_IN_CLOUD` (overridable by `letter_mode`) | **redacted** bill + findings |
| 6. Restore + privacy ledger | Local JS | none | model output + token map |

The **Privacy ledger** shows, for every AI step, the mode that was requested and where the step actually ran (the SDK's `response.inferenceSource`: `on_device` / `in_cloud`). It also shows how many identifiers left the device, and that number is always **0**.

If no model is reachable (no Gemini Nano and no Firebase project), BillShield still works on its **local tier**: the rule audit, the PHI firewall, and a deterministic explanation and letter template. Each output is labelled with where it came from.

## How Firebase AI Logic is used (code pointers)

- [`src/firebase.js`](src/firebase.js):
  - `initializeApp` and **App Check** (`ReCaptchaV3Provider`, `ReCaptchaEnterpriseProvider`, or a debug token);
  - **Remote Config** (`on_device_max_chars`, `cloud_model`, `letter_mode`);
  - `getAI(app, { backend: new GoogleAIBackend() })` and `getGenerativeModel(ai, { mode, inCloudParams, onDeviceParams })`, with one model per (mode, task);
  - `initializeDeviceModel()` called on the user's click, with download progress shown in the status chip;
  - `onDeviceParams.promptOptions.responseConstraint` (a JSON schema) for the on-device name sweep.
- [`src/hybrid.js`](src/hybrid.js): the routing policy (`chooseMode`), the PHI guard (`guardPrompt` → `PhiLeakError`), and `runTask`, which calls `model.generateContent()`, records `inferenceSource`, and falls back locally.
- [`src/redact.js`](src/redact.js): a reversible tokeniser. The same value always gets the same token, and names found by Gemini Nano are scrubbed everywhere.
- [`src/audit.js`](src/audit.js) / [`src/parse.js`](src/parse.js): a deterministic parser and rule engine, with CMS sources linked in the findings.

```mermaid
flowchart LR
  A[Raw bill text] --> B[PHI firewall<br/>local tokeniser]
  A -->|ONLY_ON_DEVICE| N[Gemini Nano<br/>hidden-name sweep]
  N --> B
  B --> R[Redacted bill]
  A --> P[Parser + rule audit<br/>No Surprises Act]
  R --> G{PHI guard}
  P --> G
  G -->|PREFER_ON_DEVICE| E[Explanation]
  G -->|PREFER_IN_CLOUD| L[Dispute letter]
  E --> X[Restore tokens locally]
  L --> X
  X --> U[UI + privacy ledger]
```

## Run it

```bash
npm ci
npm run build      # bundles src/ → public/app.js (esbuild)
npm run serve      # http://localhost:5173
```

Without Firebase configured, the app runs its local tier. To turn on hybrid AI:

1. Create a free Firebase project, then open **AI Services → AI Logic → Get started** and choose the **Gemini Developer API** (no billing needed).
2. Register a **Web app** and paste its config into [`public/firebase-config.js`](public/firebase-config.js).
3. Set up **App Check**: either a reCAPTCHA v3 / Enterprise site key for your domain, or (for local judging) a debug token registered under *App Check → Manage debug tokens*:
   ```js
   window.BILLSHIELD_FIREBASE = {
     firebaseConfig: { apiKey: '…', authDomain: '….firebaseapp.com', projectId: '…', appId: '…' },
     appCheck: { recaptchaV3SiteKey: '…' } // or { debugToken: '…' }
   };
   ```
4. Optional: add **Remote Config** parameters `on_device_max_chars` (number), `cloud_model` (string), and `letter_mode` (`prefer_in_cloud` | `prefer_on_device` | `only_on_device`).
5. For on-device inference, use Chrome desktop 139 or later with `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` enabled. The first click starts the Gemini Nano download.

## Quality

```bash
npm test             # 24 unit tests: redaction, parser, audit rules, hybrid routing, PHI guard
npm run lint         # ESLint, 0 problems
npm run qa:browser   # 29 Chrome end-to-end checks + screenshots in docs/screenshots/
```

The Chrome suite runs in two configurations:

- **Local tier**, with no model.
- A **routing harness** that stands in for Firebase AI Logic's `GenerativeModel` on a Gemini Nano-capable device (`PREFER/ONLY_ON_DEVICE` → `on_device`, `PREFER_IN_CLOUD` → `in_cloud`).

The harness records every prompt so the test can assert that **no identifier appears in any cloud-eligible prompt**. It also checks that long bills move the explanation to the cloud, and that cloud output is restored with real names locally.

## Screenshots

| | |
|---|---|
| ![Start](docs/screenshots/01-start.png) | ![ER audit](docs/screenshots/02-er-results.png) |
| ![Good Faith Estimate dispute](docs/screenshots/03-gfe-dispute.png) | ![Hybrid routing (test harness)](docs/screenshots/04-hybrid-routing-test-harness.png) |

`04` was captured with the routing test harness (labelled "Model: test harness" in the header).

## Sample data

The three sample statements in [`src/samples.js`](src/samples.js) are **synthetic**. The people, providers, and IDs are fictional. They follow the layout of real hospital statements and use real public billing codes (CPT/HCPCS short descriptions).

## Limitations

- The parser targets common text statement layouts. Scanned PDFs need OCR first; the hybrid SDK's on-device image input is a natural next step.
- Rule checks flag *potential* issues and link to the CMS sources. BillShield is not legal or medical advice.
- On-device inference needs Chrome desktop with Gemini Nano. Other browsers fall back to the cloud (redacted only) or to the local tier.

## License

[MIT](LICENSE) © 2026 Mohammad Hoque
