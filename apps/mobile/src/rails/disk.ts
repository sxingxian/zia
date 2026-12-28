// The lines can be fetched again; which stations were saved goes with the person's backup.
import { File, Paths } from 'expo-file-system';

const file = (name: string) => new File(name === 'choices' ? Paths.document : Paths.cache, `rails-${name}.json`);
export const load = async (name: string) => (file(name).exists ? file(name).text() : null);
export const save = async (name: string, text: string) => { file(name).writeSync(text); };
