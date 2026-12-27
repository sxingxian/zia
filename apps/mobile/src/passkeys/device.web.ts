// The same in a browser (device.ts)
import { sorry } from './sorry';

type Json = { toJSON(): { id: string; rawId: string; response: object } };
type Browser = { parseCreationOptionsFromJSON(q: object): PublicKeyCredentialCreationOptions; parseRequestOptionsFromJSON(q: object): PublicKeyCredentialRequestOptions; signalAllAcceptedCredentials?(o: object): Promise<void> };
const has = typeof window === 'undefined' ? undefined : (window.PublicKeyCredential as unknown as Browser | undefined);
const answer = (c: Credential | null) => { if (!c) throw new Error('none'); return (c as unknown as Json).toJSON(); };
export const device = {
  here: !!has?.parseCreationOptionsFromJSON,
  name: 'A browser',
  make: async (question: object) => { try { return answer(await navigator.credentials.create({ publicKey: has!.parseCreationOptionsFromJSON(question) })); } catch (e) { return sorry(e); } },
  sign: async (question: object) => { try { return answer(await navigator.credentials.get({ publicKey: has!.parseRequestOptionsFromJSON(question) })); } catch (e) { return sorry(e); } },
  only: (rpId: string, userId: string, ids: string[]) => void has?.signalAllAcceptedCredentials?.({ rpId, userId, allAcceptedCredentialIds: ids }).catch(() => undefined),
};
