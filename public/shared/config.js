// Boabe: public configuration for the browser apps. Nothing here is secret.
// Fill in the real Firebase web config once the production project exists.
// On localhost the apps use the emulators (project demo-boabe) and ignore these values.
window.BOABE_CONFIG = {
  firebase: {
    apiKey: 'REPLACE_ME',
    authDomain: 'boabe-app.firebaseapp.com',
    projectId: 'boabe-app',
    appId: 'REPLACE_ME'
  },
  emulatorProjectId: 'demo-boabe',
  // Public half of the VAPID key pair (the private half is a Worker secret).
  vapidPublicKey: 'REPLACE_ME',
  privacyVersion: '2026-01'
};
