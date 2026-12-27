// A browser does not make the film
export const canMake = false;
export const film = null as { canSave: boolean; start(uri: string, wide: number, high: number, fps: number): Promise<void>; add(dots: Uint8Array): Promise<void>; finish(): Promise<void>; drop(): Promise<void>; save(uri: string, name: string): Promise<void> } | null;
export const png = (_: string, base64: string) => `data:image/png;base64,${base64}`;
export const filmUri = (_: number) => '';
export const send = async (_: string) => undefined;
export const forgetYear = () => undefined;
