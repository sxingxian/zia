// The picture of an invitation, only in the cache folder of this phone. Our server never has it.
import { Platform, Share } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { bmp } from './picture';

const native = requireOptionalNativeModule<{ send(uri: string, text: string): Promise<void> }>('ZiaSend');
export const canSend = Platform.OS === 'ios' || !!native; // a picture and words together
const folder = () => new Directory(Paths.cache, 'invite');

const inside = (name: string) => new File(folder(), name);

async function jpeg(from: string, name: string) {
  const image = await ImageManipulator.manipulate(from).renderAsync();
  try {
    const made = new File((await image.saveAsync({ compress: 0.86, format: SaveFormat.JPEG })).uri), to = inside(name);
    if (to.exists) to.delete();
    await made.move(to);
  } finally { image.release(); }
  return inside(name);
}

// The map alone, as it is shown on the card
export async function keepMap(dots: Uint8Array, side: number, name: string) {
  const d = folder(), raw = inside('map.bmp');
  if (!d.exists) d.create({ intermediates: true });
  await raw.write(bmp(dots, side));
  try { return (await jpeg(raw.uri, `${name}.jpg`)).uri; } finally { raw.delete(); }
}

// png: the finished card, as base64
export async function send(png: string, text: string) {
  const f = await jpeg(`data:image/png;base64,${png.replace(/\s/g, '')}`, 'zia.jpg');
  if (native) await native.send(f.contentUri, text);
  else await Share.share({ message: text, url: f.uri });
}

export function forgetInvite() { if (Platform.OS !== 'web' && folder().exists) folder().delete(); }
