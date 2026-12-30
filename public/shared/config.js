// Portafiltru: public configuration for the browser apps. Nothing here is secret.
// On localhost the apps use the emulators (project demo-boabe) and ignore these values.
window.BOABE_CONFIG = {
  firebase: {
    apiKey: 'AIzaSyBKuyXyZ02ck_zExrgKmlRPaX6HjuBwjjs',
    authDomain: 'boabe-2195c.firebaseapp.com',
    projectId: 'boabe-2195c',
    appId: '1:991515399598:web:fc3ce4417bf261bc7ce43f'
  },
  // Google sign-in goes through https://<this host>/__/auth/ (proxied by the Worker to firebaseapp.com).
  authOnSameHost: true,
  emulatorProjectId: 'demo-boabe',
  // Public half of the VAPID key pair (the private half is a Worker secret).
  vapidPublicKey: 'BP7GRZmAXFJL8AE1TPH1n3rQkFV8DnyCJlji-RpbBjQ8VvSpp1NkMHrWNfrdC8OAF9Gq2ikwsmQCFD5qV9qHMXc',
  privacyVersion: '2026-01',
  // API and media origin: '' on the web (same origin); the Worker URL in the native apps (set by native/**).
  apiBase: '',
  // true only inside the Capacitor apps.
  native: false,
  // Show "Continuă cu Apple" (needs the Apple provider enabled in Firebase).
  appleSignIn: false
};
