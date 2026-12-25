import { Platform } from 'react-native';

// Sharing while Zia is closed. Off unless the build asks for it, and then app.config.js also puts the phone's
// permissions for it into the app. Store builds stay without it until Google and Apple have approved it.
export const BACKGROUND = process.env.EXPO_PUBLIC_BACKGROUND === '1' && Platform.OS !== 'web';
