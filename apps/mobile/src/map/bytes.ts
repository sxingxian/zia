import { File } from 'expo-file-system';

export const bytes = (uri: string) => new File(uri).bytes();
