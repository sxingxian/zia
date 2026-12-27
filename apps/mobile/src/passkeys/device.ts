// What the phone itself does for signing in with a fingerprint, a face or the screen lock
import { Platform } from 'react-native';
import { Passkey } from 'react-native-passkey';
import { sorry } from './sorry';

type Answer = { id: string; rawId?: string; response: object };
export const device = {
  here: Passkey.isSupported(),
  name: String((Platform.constants as { Model?: string }).Model ?? (Platform.OS === 'ios' ? 'iPhone' : 'Android phone')).slice(0, 60),
  make: (question: object): Promise<Answer> => Passkey.create(question as Parameters<typeof Passkey.create>[0]).catch(sorry),
  sign: (question: object): Promise<Answer> => Passkey.get(question as Parameters<typeof Passkey.get>[0]).catch(sorry),
  // so that the phone no longer offers what was removed here. Older phones do not listen, and lose nothing by it
  only: (rpId: string, userId: string, ids: string[]) => void Passkey.signalAllAcceptedCredentials({ rpId, userId, allAcceptedCredentialIds: ids }).catch(() => undefined),
};
