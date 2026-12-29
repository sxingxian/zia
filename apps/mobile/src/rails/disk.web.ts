export const load = async (name: string) => localStorage.getItem(`zia.rails.${name}`);
export const save = async (name: string, text: string) => localStorage.setItem(`zia.rails.${name}`, text);
