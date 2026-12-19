export type Mailer = (to: string, code: string) => Promise<void>;

export function resendMailer(apiKey: string, from: string): Mailer {
  return async (to, code) => {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to,
        subject: `${code} is your Zia code`,
        text: `Your Zia sign-in code is ${code}\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.`,
      }),
    });
    if (!res.ok) throw new Error(`email provider answered ${res.status}`);
  };
}
