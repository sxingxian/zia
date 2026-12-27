// Signing in with a fingerprint, a face or the screen lock. The server asks (apps/api/src/passkeys.ts), the phone signs.
import { Platform } from 'react-native';
import type { Me, Passkey } from '@zia/shared';
import { api, HttpError } from '../api';
import { device } from './device';
import { Closed, Sorry } from './sorry';

type Question = { challenge: string; rpId: string };
const OLD = 4 * 60_000; // a question is good for five minutes

// Asked as soon as the sign-in screen opens, so that the phone's own screen comes up at once. Null: not on this phone,
// or our server is not ready for it.
export async function question() {
  if (!device.here) return null;
  const q = await api<Question>('/auth/passkey/start', { body: {} }).catch(() => null);
  return q && { q, at: Date.now() };
}
export type Asked = NonNullable<Awaited<ReturnType<typeof question>>>;
export async function enter(asked: Asked) {
  const { q } = Date.now() - asked.at > OLD ? ((await question()) ?? asked) : asked;
  return (await api<{ token?: string }>('/auth/passkey', { body: { answer: await device.sign(q), device: Platform.OS } })).token;
}

export const passkeys = {
  here: device.here,
  list: () => api<Passkey[]>('/me/passkeys'),
  async add() {
    const q = await api<object>('/me/passkeys/start', { body: {} });
    return api<Passkey[]>('/me/passkeys', { body: { answer: await device.make(q), name: device.name } });
  },
  async remove(id: string, me: Me) {
    const left = await api<Passkey[]>(`/me/passkeys/${id}`, { method: 'DELETE' });
    void question().then((q) => q && device.only(q.q.rpId, btoa(me.id).replace(/=+$/, ''), left.map((k) => k.id)));
    return left;
  },
};
// Whether to offer it after signing in by email: only to those who have it nowhere yet
export const offer = async () => device.here && (await Promise.all([question(), passkeys.list()]).then(([q, all]) => !!q && !all.length, () => false));

// null: nothing to say, the person closed the phone's own screen
export const says = (e: unknown) => (e instanceof Closed ? null : e instanceof Sorry || e instanceof HttpError ? e.message : 'Something went wrong.');
