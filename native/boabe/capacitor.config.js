// Portafiltru (customer app). Web files: scripts/build-native.sh boabe -> www/.
module.exports = require('../capacitor.common.cjs')({
  dir: __dirname,
  appId: 'ro.portafiltru.app',
  appName: 'Portafiltru',
  background: '#fbe9e2',
  statusStyle: 'DEFAULT',
  plugins: {
    FirebaseAuthentication: {
      skipNativeAuth: true,             // native sign-in only returns the credential; the web Firebase SDK signs in
      providers: ['google.com', 'apple.com']
    }
  },
  spmTraits: { '@capacitor-firebase/authentication': ['Google'] }
});
