// A browser may be anyone's, so nothing of the family stays in it. Only what waits to be sent survives a reload of this tab.
const key = (name: string) => `zia.things.${name}`;
export const shelf = {
  async load(name: string) { return name.endsWith('.out') ? sessionStorage.getItem(key(name)) : null; },
  async save(name: string, text: string | null) {
    if (!name.endsWith('.out')) return;
    if (text === null) sessionStorage.removeItem(key(name)); else sessionStorage.setItem(key(name), text);
  },
  async clear() { for (const k of Object.keys(sessionStorage)) if (k.startsWith('zia.things.')) sessionStorage.removeItem(k); },
};
