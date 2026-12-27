// Android: hold Zia's icon and "SOS" appears; dragged out, it becomes an icon of its own on the phone's home screen.
// It opens the page with the large button (app/(app)/press.tsx). It never sends anything by itself.
const { withAndroidManifest, withDangerousMod, withStringsXml, AndroidConfig } = require('expo/config-plugins');
const { cpSync, mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const WORDS = { zia_sos: 'SOS', zia_sos_long: 'I need help' };
const xml = (app) => `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <shortcut android:shortcutId="sos" android:enabled="true" android:icon="@drawable/zia_sos" android:shortcutShortLabel="@string/zia_sos" android:shortcutLongLabel="@string/zia_sos_long">
    <intent android:action="android.intent.action.VIEW" android:data="zia://press" android:targetPackage="${app}" android:targetClass="${app}.MainActivity" />
  </shortcut>
</shortcuts>
`;

module.exports = (config) => {
  config = withStringsXml(config, (c) => {
    c.modResults = AndroidConfig.Strings.setStringItem(Object.entries(WORDS).map(([name, _]) => ({ $: { name, translatable: 'false' }, _ })), c.modResults);
    return c;
  });
  config = withAndroidManifest(config, (c) => {
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    main['meta-data'] = [...(main['meta-data'] ?? []).filter((m) => m.$['android:name'] !== 'android.app.shortcuts'), { $: { 'android:name': 'android.app.shortcuts', 'android:resource': '@xml/zia_shortcuts' } }];
    return c;
  });
  return withDangerousMod(config, ['android', (c) => {
    const res = join(c.modRequest.platformProjectRoot, 'app/src/main/res');
    cpSync(join(__dirname, 'res'), res, { recursive: true });
    mkdirSync(join(res, 'xml'), { recursive: true });
    writeFileSync(join(res, 'xml/zia_shortcuts.xml'), xml(c.android.package));
    return c;
  }]);
};
