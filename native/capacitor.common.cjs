// Shared Capacitor config for native/boabe and native/casa (CommonJS, loaded by the Capacitor CLI).
const fs = require('fs');
const path = require('path');

const FIREBASE_PLUGINS = ['@capacitor-firebase/authentication', '@capacitor-firebase/messaging'];

// Plugins listed in the app's package.json.
function installedPlugins(dir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  return Object.keys(pkg.dependencies || {}).filter(n => !['@capacitor/core', '@capacitor/ios', '@capacitor/android'].includes(n));
}

// Android Firebase plugins crash at startup without google-services.json, so they are left out until it exists.
// iOS plugins only log a warning without GoogleService-Info.plist, so iOS always gets all of them.
function androidPlugins(dir) {
  const all = installedPlugins(dir);
  if (fs.existsSync(path.join(dir, 'android/app/google-services.json'))) return all;
  return all.filter(n => !FIREBASE_PLUGINS.includes(n));
}

module.exports = function makeConfig({ dir, appId, appName, background, statusStyle, plugins = {}, ios = {}, spmTraits }) {
  return {
    appId,
    appName,
    webDir: 'www',
    backgroundColor: background,
    loggingBehavior: 'debug',
    android: {
      includePlugins: androidPlugins(dir)
    },
    ios: Object.assign({ scheme: 'App' }, ios),
    experimental: spmTraits ? { ios: { spm: { swiftToolsVersion: '6.1', packageTraits: spmTraits } } } : undefined,
    plugins: Object.assign({
      SplashScreen: {
        launchShowDuration: 2500,       // safety net: native.js hides it as soon as the page has loaded
        launchAutoHide: true,
        launchFadeOutDuration: 250,
        backgroundColor: background,
        showSpinner: false,
        androidScaleType: 'CENTER_CROP',
        splashFullScreen: false,
        splashImmersive: false
      },
      StatusBar: { style: statusStyle, overlaysWebView: true },
      FirebaseMessaging: { presentationOptions: ['alert', 'badge', 'sound'] }
    }, plugins)
  };
};
