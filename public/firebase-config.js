// BillShield Firebase config. Web config values are public identifiers, not secrets.
// Fill these in after creating a free Firebase project with AI Logic (Gemini Developer API) enabled.
// Leave as null to run BillShield's local tier only (rule audit + PHI firewall + templates).
window.BILLSHIELD_FIREBASE = null;
/* Example:
window.BILLSHIELD_FIREBASE = {
  firebaseConfig: { apiKey: '...', authDomain: '....firebaseapp.com', projectId: '...', appId: '1:...:web:...' },
  appCheck: { recaptchaV3SiteKey: '...' } // or { debugToken: '<token registered in App Check>' } for local judging
};
*/
