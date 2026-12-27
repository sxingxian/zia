// Small notes about buses. Saved stops and choices go with the person's backup, the list of stops can be fetched again.
import { File, Paths } from 'expo-file-system';

const file = (name: string) => new File(/^(saved|choices)/.test(name) ? Paths.document : Paths.cache, `bus-${name}.json`);
export const load = async (name: string) => (file(name).exists ? file(name).text() : null);
export const save = async (name: string, text: string) => { file(name).writeSync(text); };
