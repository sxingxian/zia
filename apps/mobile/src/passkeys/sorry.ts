// What went wrong on the phone, in our words. Someone who only closed the phone's own screen needs none.
export class Sorry extends Error {}
export class Closed extends Error {}

const SAYS: Record<string, string> = {
  NoCredentials: 'Nothing is saved on this phone yet. Sign in with your email.',
  NoCreateOption: 'Your phone needs a screen lock and a Google account for this.',
  CredentialAlreadyExists: 'This phone already signs in to your account.',
  InvalidStateError: 'This phone already signs in to your account.',
  NotSupported: 'This phone can’t do that. Your email always works.',
};
export function sorry(e: unknown): never {
  const { error, name } = (e ?? {}) as { error?: string; name?: string }, what = error ?? name ?? '';
  if (what === 'UserCancelled' || what === 'Aborted' || what === 'NotAllowedError' || what === 'AbortError') throw new Closed();
  throw new Sorry(SAYS[what] ?? 'That didn’t work. Your email always works.');
}
