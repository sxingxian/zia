export const load = async (name: string) => localStorage.getItem(`zia.bus.${name}`);
export const save = async (name: string, text: string) => localStorage.setItem(`zia.bus.${name}`, text);
