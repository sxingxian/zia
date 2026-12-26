// The website has no route finder, so no roads
export const path = (name: string) => name;
export const files = { list: async () => [], names: async () => [], size: async () => null, read: async () => null, write: async () => undefined, remove: async () => undefined };
