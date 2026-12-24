export const bytes = async (uri: string) => (await fetch(uri)).blob();
