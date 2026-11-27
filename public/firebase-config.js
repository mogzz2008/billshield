// BillShield Firebase config. Web config values are public identifiers, not secrets
// (access is controlled by Firebase AI Logic / App Check and API-key restrictions, not by hiding these).
// Project: billshield-hybrid-ai (free Spark plan, Firebase AI Logic with the Gemini Developer API).
// Open the app with ?local=1 to skip Firebase and run the local tier only (used by the offline test suite).
window.BILLSHIELD_FIREBASE = new URLSearchParams(location.search).has('local')
  ? null
  : {
      firebaseConfig: {
        apiKey: 'AIzaSyCVbGseBmeUBNyrJNArK6ctG9OpgQUfkuo',
        authDomain: 'billshield-hybrid-ai.firebaseapp.com',
        projectId: 'billshield-hybrid-ai',
        storageBucket: 'billshield-hybrid-ai.firebasestorage.app',
        messagingSenderId: '533852000485',
        appId: '1:533852000485:web:f1cc072cf6b401e98b840c'
      },
    };
