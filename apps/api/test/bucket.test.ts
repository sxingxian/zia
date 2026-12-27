import { describe, expect, it } from 'vitest';
import { photoBucket, wayTo } from '../src/bucket';
import { KeyRefused } from '../src/keys';
import { backblaze, type Cloud } from './backblaze';

const SECRET = 'ab'.repeat(32), NAME = 'room/one/big', words = new TextEncoder().encode('a photo of the family');
const make = (cloud: Cloud, secret = SECRET, key = 'id:key') => photoBucket((ask) => ask(key), secret, ((r: Request | string, init?: RequestInit) => backblaze(new Request(r, init), cloud)) as typeof fetch);

describe('the bucket for moments', () => {
  it('holds nothing that can be read there, and gives it back whole', async () => {
    const cloud: Cloud = new Map(), b = make(cloud);
    await b.put(NAME, words);
    const there = cloud.get(NAME)![0]!.data;
    expect(Buffer.from(there).includes('family')).toBe(false);
    expect(there.length).toBe(words.length + 28);
    expect(await b.get(NAME)).toEqual(words);
    expect(await b.get('room/two/big')).toBeNull();
    await b.put(NAME, words);
    expect(cloud.get(NAME)![1]!.data).not.toEqual(there); // never locked the same way twice
  });
  it('does not open with another secret, nor under another name', async () => {
    const cloud: Cloud = new Map();
    await make(cloud).put(NAME, words);
    await expect(make(cloud, 'cd'.repeat(32)).get(NAME)).rejects.toThrow();
    cloud.set('room/two/big', cloud.get(NAME)!);
    await expect(make(cloud).get('room/two/big')).rejects.toThrow();
  });
  it('says how full it is, with every version', async () => {
    const cloud: Cloud = new Map(), b = make(cloud);
    expect(await b.used()).toEqual({ bytes: 0, more: false });
    for (const n of [NAME, NAME, 'room/one/full', 'room/two/big', 'other/one/big']) await b.put(n, words);
    expect(await b.used()).toEqual({ bytes: 5 * (words.length + 28), more: false });
    for (let i = 0; i < 80; i++) await b.put(`room/${i}/big`, words);
    expect((await b.used()).more).toBe(true);
  });
  it('deletes every version of one photo, and only of that one', async () => {
    const cloud: Cloud = new Map(), b = make(cloud);
    for (const n of [NAME, NAME, 'room/one/full', 'room/one2/big', 'other/one/big']) await b.put(n, words);
    await b.drop('room/one');
    expect([...cloud.keys()].sort()).toEqual(['other/one/big', 'room/one2/big']);
    await b.drop('room/one'); // nothing left is fine
  });
  it('takes only a key for one bucket that may do all it needs', async () => {
    const says = (allowed: object, s3ApiUrl = 'https://s3.eu-central-003.backblazeb2.com') => (async () => Response.json({ apiInfo: { storageApi: { s3ApiUrl, allowed } } })) as unknown as typeof fetch;
    const all = ['listFiles', 'readFiles', 'writeFiles', 'deleteFiles'], one = [{ name: 'zia' }];
    expect((await wayTo('id:key', says({ buckets: one, capabilities: all }))).at).toBe('https://s3.eu-central-003.backblazeb2.com/zia');
    for (const f of [says({ buckets: null, capabilities: all }), says({ buckets: [...one, ...one], capabilities: all }), says({ buckets: one, capabilities: ['readFiles'] }), says({ buckets: one, capabilities: all }, 'https://evil.example')]) await expect(wayTo('id:key', f)).rejects.toBeInstanceOf(KeyRefused);
    await expect(wayTo('only-one-part')).rejects.toBeInstanceOf(KeyRefused);
    await expect(make(new Map(), SECRET, 'id:wrong').get(NAME)).rejects.toBeInstanceOf(KeyRefused);
  });
});
