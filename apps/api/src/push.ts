// Notifications for phones, through Expo. They pass through Expo and then Google or Apple, so nothing private goes in.
const PUSH = 'https://exp.host/--/api/v2/push/send'; // up to 100 at once
export type Note = { to: string; title?: string; body?: string } & Record<string, unknown>;
export type Ticket = { status: 'ok' | 'error'; details?: { error?: string } };

// One ticket for each, or null when Expo did not take them.
// shortcut: Expo's receipts, 15 minutes later, are not read; a phone that is gone is noticed at the next one.
export async function push(notes: Note[], token?: string): Promise<Ticket[] | null> {
  const all: Ticket[] = [];
  for (let i = 0; i < notes.length; i += 100) {
    const res = await fetch(PUSH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(notes.slice(i, i + 100)),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    const got = res?.ok ? ((await res.json().catch(() => null)) as { data?: Ticket[] } | null)?.data : null;
    if (!got) { console.error('push:', res?.status ?? 'no answer'); return null; }
    all.push(...got);
  }
  return all;
}
