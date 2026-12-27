// Which Zia this is, for telling an old one from a new one
import Constants from 'expo-constants';

const { version, android } = Constants.expoConfig ?? {};
export const BUILD = android?.versionCode; // test apps: the number in the name of the file too
export const APP = `Zia ${version ?? ''}${BUILD ? ` (${BUILD})` : ''}`;
