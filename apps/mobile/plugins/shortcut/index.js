// Android: hold Zia's icon and "SOS" and "New plan" appear; dragged out, each becomes an icon of its own on the phone's home
// screen. SOS opens the page with the large button (app/(app)/press.tsx). It never sends anything by itself.
const { withAndroidManifest, withDangerousMod, withStringsXml, AndroidConfig } = require('expo/config-plugins');
const { cpSync, mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const WORDS = { zia_sos: 'SOS', zia_sos_long: 'I need help', zia_plan: 'New plan', zia_plan_long: 'New plan' };
const PAGES = { sos: 'press', plan: 'plan' };
const xml = (app) => `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
${Object.entries(PAGES).map(([id, page]) => `  <shortcut android:shortcutId="${id}" android:enabled="true" android:icon="@drawable/zia_${id}" android:shortcutShortLabel="@string/zia_${id}" android:shortcutLongLabel="@string/zia_${id}_long">
    <intent android:action="android.intent.action.VIEW" android:data="zia://${page}" android:targetPackage="${app}" android:targetClass="${app}.MainActivity" />
  </shortcut>`).join('\n')}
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
