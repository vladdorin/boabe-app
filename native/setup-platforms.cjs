// Applies the Portafiltru settings to the generated iOS and Android projects. Idempotent; scripts/build-native.sh
// runs it before every sync, so it is also what to run after `npx cap add ios|android` recreates a platform.
//   node native/setup-platforms.cjs <boabe|casa>      env LINK_HOST (default: host of APP_URL)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const APP = process.argv[2];
if (!['boabe', 'casa'].includes(APP)) { console.error('Folosire: node native/setup-platforms.cjs <boabe|casa>'); process.exit(1); }
const DIR = path.join(__dirname, APP);
const LINK_HOST = process.env.LINK_HOST || new URL(process.env.APP_URL || 'https://portafiltru.vladvdorin.workers.dev').host;
const CUSTOMER = APP === 'boabe';

const read = f => fs.readFileSync(f, 'utf8');
const write = (f, s) => { if (!fs.existsSync(f) || read(f) !== s) fs.writeFileSync(f, s); };

// ---------------- iOS ----------------
function ios() {
  const appDir = path.join(DIR, 'ios/App/App');
  if (!fs.existsSync(appDir)) return;
  const plist = path.join(appDir, 'Info.plist');
  const pb = (...cmds) => {
    for (const c of cmds) { try { execFileSync('/usr/libexec/PlistBuddy', ['-c', c, plist], { stdio: 'pipe' }); } catch (_) {} }
  };
  const set = (key, type, value) => pb(`Delete :${key}`, `Add :${key} ${type} ${value}`);
  const setArray = (key, values) => pb(`Delete :${key}`, `Add :${key} array`, ...values.map((v, i) => `Add :${key}:${i} string ${v}`));

  set('CFBundleDevelopmentRegion', 'string', 'ro');
  setArray('UIRequiredDeviceCapabilities', ['arm64']);
  set('ITSAppUsesNonExemptEncryption', 'bool', 'false');   // only HTTPS: no export compliance questions per upload
  setArray('UIBackgroundModes', ['remote-notification']);
  // The customer app is portrait on iPhone; the staff app also turns, for tablets at the counter.
  setArray('UISupportedInterfaceOrientations', CUSTOMER
    ? ['UIInterfaceOrientationPortrait']
    : ['UIInterfaceOrientationPortrait', 'UIInterfaceOrientationLandscapeLeft', 'UIInterfaceOrientationLandscapeRight']);
  if (!CUSTOMER) {
    set('NSCameraUsageDescription', 'string', '"Portafiltru Casă folosește camera ca să scaneze codul QR al clientului la casă și ca să faci poze pentru pagina cafenelei."');
    set('NSPhotoLibraryUsageDescription', 'string', '"Portafiltru Casă îți deschide pozele ca să alegi imagini pentru pagina, meniul și cardul cafenelei."');
  }

  // Entitlements: push for both; Sign in with Apple and universal links only in the customer app.
  const ent = ['<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">', '<dict>',
    '\t<key>aps-environment</key>', '\t<string>development</string>'];
  if (CUSTOMER) ent.push(
    '\t<key>com.apple.developer.applesignin</key>', '\t<array>', '\t\t<string>Default</string>', '\t</array>',
    '\t<key>com.apple.developer.associated-domains</key>', '\t<array>', `\t\t<string>applinks:${LINK_HOST}</string>`, '\t</array>');
  ent.push('</dict>', '</plist>', '');
  write(path.join(appDir, 'App.entitlements'), ent.join('\n'));

  // AppDelegate: hand the APNs token and remote notifications to the Firebase Messaging plugin.
  const delegate = path.join(appDir, 'AppDelegate.swift');
  let ad = read(delegate);
  if (!ad.includes('FirebaseMessagingPlugin')) {
    ad = ad.replace('import Capacitor\n', 'import Capacitor\nimport FirebaseMessagingPlugin\n');
    ad = ad.replace(/\n}\s*$/, `

    // Push (FCM): see NATIVE.md
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any], fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        FirebaseMessagingPlugin.handleRemoteNotificationReceived(userInfo, completionHandler: completionHandler)
    }
}
`);
    write(delegate, ad);
  }

  // Xcode project: entitlements file, and a build phase that copies GoogleService-Info.plist only if it exists,
  // so the app builds and starts (without Firebase) before the owner adds the file.
  const pbx = path.join(DIR, 'ios/App/App.xcodeproj/project.pbxproj');
  let p = read(pbx);
  if (!p.includes('CODE_SIGN_ENTITLEMENTS')) {
    p = p.replace(/(PRODUCT_BUNDLE_IDENTIFIER = [^;]+;)/g, '$1\n\t\t\t\tCODE_SIGN_ENTITLEMENTS = App/App.entitlements;');
  }
  const FILE = 'B0ABE0000000000000000001', PHASE = 'B0ABE0000000000000000002';
  if (!p.includes(PHASE)) {
    p = p.replace('/* End PBXFileReference section */',
      `\t\t${FILE} /* App.entitlements */ = {isa = PBXFileReference; lastKnownFileType = text.plist.entitlements; path = App.entitlements; sourceTree = "<group>"; };\n/* End PBXFileReference section */`);
    p = p.replace(/(504EC3131FED79650016851F \/\* Info\.plist \*\/,\n)/, `$1\t\t\t\t${FILE} /* App.entitlements */,\n`);
    const script = 'GSI=\\"${SRCROOT}/App/GoogleService-Info.plist\\"\\nif [ -f \\"$GSI\\" ]; then\\n  cp \\"$GSI\\" \\"${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}/GoogleService-Info.plist\\"\\nelse\\n  echo \\"warning: GoogleService-Info.plist lipseste: Firebase (login Google/Apple, push) e dezactivat. Vezi NATIVE.md.\\"\\nfi\\n';
    p = p.replace('/* End PBXResourcesBuildPhase section */', `/* End PBXResourcesBuildPhase section */

/* Begin PBXShellScriptBuildPhase section */
\t\t${PHASE} /* Copy GoogleService-Info.plist */ = {
\t\t\tisa = PBXShellScriptBuildPhase;
\t\t\talwaysOutOfDate = 1;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t);
\t\t\tinputPaths = (
\t\t\t);
\t\t\tname = "Copy GoogleService-Info.plist";
\t\t\toutputPaths = (
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t\tshellPath = /bin/sh;
\t\t\tshellScript = "${script}";
\t\t\tshowEnvVarsInLog = 0;
\t\t};
/* End PBXShellScriptBuildPhase section */`);
    p = p.replace(/(504EC3021FED79650016851F \/\* Resources \*\/,\n)/, `$1\t\t\t\t${PHASE} /* Copy GoogleService-Info.plist */,\n`);
    // The copy script reads a file that Xcode does not track.
    p = p.replace(/(PRODUCT_BUNDLE_IDENTIFIER = [^;]+;)/g, '$1\n\t\t\t\tENABLE_USER_SCRIPT_SANDBOXING = NO;');
  }
  // iPhone only for the customer app (no iPad screenshots needed); iPhone and iPad for the staff app.
  p = p.replace(/TARGETED_DEVICE_FAMILY = "[0-9,]+";/g, `TARGETED_DEVICE_FAMILY = "${CUSTOMER ? '1' : '1,2'}";`);
  write(pbx, p);
}

// ---------------- Android ----------------
function android() {
  const main = path.join(DIR, 'android/app/src/main');
  if (!fs.existsSync(main)) return;
  const mf = path.join(main, 'AndroidManifest.xml');
  let m = read(mf);

  // App links (customer app): /j/{slug} and /?cafe=... (the query is not part of the match, so the path is "/").
  m = m.replace(/\n\s*<!-- boabe:links -->[\s\S]*?<!-- \/boabe:links -->/, '');
  if (CUSTOMER) {
    m = m.replace(/(<category android:name="android.intent.category.LAUNCHER" \/>\s*<\/intent-filter>)/, `$1
            <!-- boabe:links -->
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="${LINK_HOST}" />
                <data android:pathPrefix="/j/" />
                <data android:path="/" />
            </intent-filter>
            <!-- /boabe:links -->`);
  }

  // Notification icon and color for FCM messages shown by the system.
  m = m.replace(/\n\s*<!-- boabe:meta -->[\s\S]*?<!-- \/boabe:meta -->/, '');
  const meta = [
    '<meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_boabe" />',
    '<meta-data android:name="com.google.firebase.messaging.default_notification_color" android:resource="@color/boabe_accent" />',
    '<meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="boabe" />'
  ];
  if (!CUSTOMER) meta.push('<meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="barcode_ui" />');
  m = m.replace(/(\s*<provider\s)/, `\n        <!-- boabe:meta -->\n        ${meta.join('\n        ')}\n        <!-- /boabe:meta -->$1`);

  if (!CUSTOMER && !m.includes('android.permission.CAMERA')) {
    m = m.replace('<uses-permission android:name="android.permission.INTERNET" />',
      '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />');
  }
  write(mf, m);

  write(path.join(main, 'res/values/boabe_colors.xml'),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="boabe_accent">#7a2f45</color>\n</resources>\n');
  // Small monochrome icon (white Portafiltru P on transparent, the basket cut out), as Android requires for the status bar.
  write(path.join(main, 'res/drawable/ic_stat_boabe.xml'), `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="642" android:viewportHeight="642">
    <group android:translateX="-330" android:translateY="-328">
        <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd"
            android:pathData="M415,340H676A214,214 0 0,1 676,768H560L415,832Z M454,486Q454,462 520,462H724Q790,462 790,486V578H756C748,622 718,646 664,646H580C526,646 496,622 488,578H454Z" />
        <path android:fillColor="#FFFFFFFF" android:pathData="M512,632L580,656L555,750L468,730Z" />
        <path android:fillColor="#FFFFFFFF" android:pathData="M472,730L554,750L518,912A54,54 0 0,1 410,892L454,752Q460,734 472,730Z" />
    </group>
</vector>
`);
}

ios();
android();
console.log(`› ${APP}: setări native aplicate (domeniu linkuri: ${LINK_HOST})`);
