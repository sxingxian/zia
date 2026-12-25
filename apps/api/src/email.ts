import { KeyRefused, type WithKey } from './keys';

export type Mailer = (to: string, code: string, why: 'sign_in' | 'delete') => Promise<void>;

export function resendMailer(withKey: WithKey, from: string, f: typeof fetch = fetch): Mailer {
  return (to, code, why) => withKey(async (key) => {
    const res = await f('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to,
        ...(why === 'delete' ? {
          subject: `${code} deletes your Zia account`,
          text: `Your code to delete your Zia account is ${code}\n\nIt works for 10 minutes, and deleting cannot be undone. Never give this code to anyone. If you did not ask for it, someone may be using your phone or your Zia account: open Zia and sign out there. Without the code nothing is deleted.`,
        } : {
          subject: `${code} is your Zia code`,
          text: `Your Zia sign-in code is ${code}\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.`,
        }),
      }),
    });
    // it says "API key is invalid" (400 or 401) or "API key is not active" (403); a 403 can also be about the address
    if ([400, 401, 403].includes(res.status) && /api key/i.test(await res.text())) throw new KeyRefused(`email provider answered ${res.status}`);
    if (!res.ok) throw new Error(`email provider answered ${res.status}`);
  });
}
