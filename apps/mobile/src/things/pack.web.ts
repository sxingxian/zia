// A browser has no chat, so nothing is locked or moved here
export type OnWay = { body: Blob; done(): void };
export const out = () => { const uri = URL.createObjectURL(new Blob(['chat'])); return { uri, path: uri, done: () => URL.revokeObjectURL(uri) }; };
