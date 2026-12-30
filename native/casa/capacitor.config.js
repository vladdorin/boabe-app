// Portafiltru Casă (staff app and café console). Web files: scripts/build-native.sh casa -> www/.
// Staff sign in with email and password through the web Firebase SDK, so there is no native auth plugin here.
module.exports = require('../capacitor.common.cjs')({
  dir: __dirname,
  appId: 'ro.portafiltru.casa',
  appName: 'Portafiltru Casă',
  background: '#3b1f2b',
  statusStyle: 'DARK'                   // light text on the dark staff header
});
