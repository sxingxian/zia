// app.json holds the settings. This adds what only some builds have:
// - EXPO_PUBLIC_BACKGROUND=1 (src/background.ts): the phone's permissions for sharing while Zia is closed, so that a store
//   build does not even ask for them. An SOS needs none of them: its service starts while Zia is in front.
// - GOOGLE_SERVICES_JSON, EAS_PROJECT_ID: where alarms for this app come from. The first is a file kept at Expo, not here;
//   Expo's own builders know the second. Without them everything works, but no alarm reaches a closed phone.
module.exports = ({ config }) => {
  const { EXPO_PUBLIC_BACKGROUND, GOOGLE_SERVICES_JSON, EAS_PROJECT_ID = process.env.EAS_BUILD_PROJECT_ID } = process.env;
  const plugins = EXPO_PUBLIC_BACKGROUND !== '1' ? config.plugins : config.plugins.map((p) => (p[0] !== 'expo-location' ? p : ['expo-location', {
    ...p[1],
    locationAlwaysAndWhenInUsePermission: 'Zia collects your location even when the app is closed, so your family can see you on their map. You can pause it at any time.',
    isAndroidBackgroundLocationEnabled: true,
    isIosBackgroundLocationEnabled: true,
  }]));
  return {
    ...config, plugins,
    ...(GOOGLE_SERVICES_JSON && { android: { ...config.android, googleServicesFile: GOOGLE_SERVICES_JSON } }),
    ...(EAS_PROJECT_ID && { extra: { ...config.extra, eas: { projectId: EAS_PROJECT_ID } } }),
  };
};
