// Where a backup is opened, and its photos and files put back where the app keeps them. Only those of messages that are here
import { Directory, File, Paths } from 'expo-file-system';
import { FILM } from '@zia/shared';
import { files } from '../moments/files';
import { papers } from '../papers/disk';
import { printOf } from '../print';
import { lock } from './lock';
import { pathOf } from './pack';

export function restoreFiles() {
  const dir = new Directory(Paths.cache, 'back');
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true });
  const file = new File(dir, 'archive'), into = new Directory(dir, 'in');
  into.create();
  return {
    path: pathOf(file.uri), into: pathOf(into.uri).replace(/\/$/, ''),
    async keep(names: string[]) {
      for (const name of names) {
        const [space, by, id, size, end] = name.split('.'), f = new File(into, name);
        if (!space || !by || !id || !size || !f.exists) continue;
        const p = lock && ((await lock({ do: 'proof', space, id })) as { data?: string } | null), d = p?.data ? (JSON.parse(p.data) as { pic?: { print: string; full?: string }; file?: { name: string; bytes: number }; video?: { bytes: number } }) : null, film = d?.file ?? (d?.video && { name: FILM, bytes: d.video.bytes });
        if (end === 'jpg' && d?.pic && (size === 'big' || size === 'full') && (await printOf(await f.bytes())) === (size === 'big' ? d.pic.print : d.pic.full)) files.restore(id, size, f.uri, { space, by });
        else if (size === 'file' && film && !papers.find(id) && f.size === film.bytes) await papers.take(id, { space, by }, f.uri, film.name);
      }
    },
    done: () => { if (dir.exists) dir.delete(); },
  };
}
