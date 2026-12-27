// What Google Play answers, turned into what Zia needs to know
import { beforeAll, describe, expect, it } from 'vitest';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { KeyMissing, KeyRefused, tryKey } from '../src/keys';
import { playKey, playShop } from '../src/plus';

let file: string, pub: string;
beforeAll(() => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  pub = publicKey;
  file = JSON.stringify({ type: 'service_account', client_email: 'zia-play@zia-1.iam.gserviceaccount.com', private_key: privateKey, private_key_id: 'ab12cd34ef', token_uri: 'https://evil.example' });
});
type Ask = { url: string; init: RequestInit };
const google = (answer: unknown, status = 200, signIn = 200) => {
  const asked: Ask[] = [];
  const f = (async (url: string, init: RequestInit) => {
    asked.push({ url, init });
    return url.startsWith('https://oauth2.googleapis.com/') ? Response.json({ access_token: 'pass' }, { status: signIn }) : Response.json(answer, { status });
  }) as typeof fetch;
  return { asked, f, shop: playShop((ask) => ask(file), f) };
};
const sub = (state: string, more = {}) => ({ subscriptionState: `SUBSCRIPTION_STATE_${state}`, acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING', externalAccountIdentifiers: { obfuscatedExternalAccountId: 'me' }, lineItems: [{ productId: 'zia_plus', expiryTime: '2099-01-01T00:00:00Z', autoRenewingPlan: { autoRenewEnabled: true } }], ...more });

describe('Google Play', () => {
  it('is asked as the service account, signed in once', async () => {
    const g = google(sub('ACTIVE'));
    expect(await g.shop.look('a/b')).toEqual({ state: 'on', until: '2099-01-01T00:00:00.000Z', renews: true, told: false, account: 'me' });
    await g.shop.look('c');
    expect(g.asked.map((a) => a.url)).toEqual(['https://oauth2.googleapis.com/token', ...['a%2Fb', 'c'].map((t) => `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/studio.midnightpoetry.zia/purchases/subscriptionsv2/tokens/${t}`)]);
    const [head, claims, signed] = (g.asked[0]!.init.body as URLSearchParams).get('assertion')!.split('.');
    expect(createVerify('RSA-SHA256').update(`${head}.${claims}`).verify(pub, signed!, 'base64url')).toBe(true);
    expect(JSON.parse(Buffer.from(claims!, 'base64url').toString())).toMatchObject({ iss: 'zia-play@zia-1.iam.gserviceaccount.com', aud: 'https://oauth2.googleapis.com/token', scope: 'https://www.googleapis.com/auth/androidpublisher' });
  });
  it.each([['PENDING', 'pending'], ['CANCELED', 'on'], ['IN_GRACE_PERIOD', 'unpaid'], ['ON_HOLD', 'unpaid'], ['PAUSED', 'unpaid'], ['EXPIRED', 'ended'], ['PENDING_PURCHASE_CANCELED', 'ended'], ['SOMETHING_NEW', 'ended']])('%s is %s', async (state, is) => {
    expect((await google(sub(state)).shop.look('t'))!.state).toBe(is);
  });
  it('knows a cancelled one, one bought again outside the app, and another product', async () => {
    expect(await google(sub('CANCELED')).shop.look('t')).toMatchObject({ renews: false });
    expect(await google(sub('CANCELED', { lineItems: [{ productId: 'zia_plus', expiryTime: '2020-01-01T00:00:00Z' }] })).shop.look('t')).toMatchObject({ state: 'ended' });
    expect(await google(sub('ACTIVE', { externalAccountIdentifiers: undefined, outOfAppPurchaseContext: { expiredExternalAccountIdentifiers: { obfuscatedExternalAccountId: 'me' } } })).shop.look('t')).toMatchObject({ account: 'me' });
    expect(await google(sub('ACTIVE', { externalAccountIdentifiers: undefined })).shop.look('t')).toMatchObject({ account: null });
    expect(await google(sub('ACTIVE', { lineItems: [{ productId: 'other', expiryTime: '2099-01-01T00:00:00Z' }] })).shop.look('t')).toBeNull();
    expect(await google({}, 404).shop.look('t')).toBeNull();
    await expect(google({}, 500).shop.look('t')).rejects.toThrow('play 500');
    await expect(google({}, 403).shop.look('t')).rejects.toThrow(KeyRefused);
    await expect(google({}, 500).shop.tell('t')).rejects.toThrow('acknowledge');
  });
  it('sells nothing without a key', async () => {
    expect(await playShop(() => Promise.reject(new KeyMissing('play'))).ready()).toBe(false);
    expect(await google({}).shop.ready()).toBe(true);
  });
  it('tries a key before it is saved', async () => {
    expect(await tryKey('play', file, google({}, 404).f)).toBe('works');
    expect(await tryKey('play', file, google({}, 403).f)).toBe('refused');
    expect(await tryKey('play', file, google({}, 404, 400).f)).toBe('refused');
    expect(await tryKey('play', file, google({}, 503).f)).toBe('down');
    expect(await tryKey('play', '{"type":"service_account"}', google({}, 404).f)).toBe('refused');
    expect(playKey(file.replace('.iam.gserviceaccount.com', '.example'))).toBeNull();
    expect(playKey('nonsense')).toBeNull();
    expect(Object.keys(playKey(file)!)).toEqual(['client_email', 'private_key', 'private_key_id']);
  });
});
