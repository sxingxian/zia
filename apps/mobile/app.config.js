// app.json holds the settings. This adds what sharing while Zia is closed needs, only in builds that have it
// (EXPO_PUBLIC_BACKGROUND=1, see src/background.ts), so that a store build does not even ask for the permission.
module.exports = ({ config }) => {
  if (process.env.EXPO_PUBLIC_BACKGROUND !== '1') return config;
  const plugins = config.plugins.map((p) => (p[0] !== 'expo-location' ? p : ['expo-location', {
    ...p[1],
    locationAlwaysAndWhenInUsePermission: 'Zia collects your location even when the app is closed, so your family can see you on their map. You can pause it at any time.',
    isAndroidBackgroundLocationEnabled: true,
    isAndroidForegroundServiceEnabled: true,
    isIosBackgroundLocationEnabled: true,
    androidForegroundServiceIcon: './assets/notice.png',
  }]));
  return { ...config, plugins };
};
