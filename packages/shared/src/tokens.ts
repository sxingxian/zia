// Homelight design tokens, shared by the app, the web app and the landing page.
export const font = { family: 'Plus Jakarta Sans', weights: [400, 500, 600, 700, 800] } as const;

export const colors = {
  light: {
    bg: '#F7F5F1', card: '#FFFFFF', ink: '#15161D', mute: '#5B5E6B', line: '#E6E2DA',
    accent: '#0E8F79', accentText: '#0B7A67', accentInk: '#FFFFFF', glow: '#FFB86B', glowText: '#8A4B00', sos: '#FF3B3F',
    danger: '#C8262A', dangerText: '#C8262A', // for what cannot be undone. `sos` is for emergencies
  },
  dark: {
    bg: '#0C0D16', card: '#161827', ink: '#F4F2EF', mute: '#A4A7B7', line: '#262A3E',
    accent: '#5EE6C8', accentText: '#5EE6C8', accentInk: '#062019', glow: '#FFB86B', glowText: '#FFB86B', sos: '#FF3B3F',
    danger: '#C8262A', dangerText: '#FF7A7C',
  },
} as const;

export type Scheme = keyof typeof colors;
export type Palette = { [K in keyof (typeof colors)['light']]: string };

export const radius = { sm: 12, md: 20, lg: 28, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 18, xl: 24, xxl: 32 } as const;
