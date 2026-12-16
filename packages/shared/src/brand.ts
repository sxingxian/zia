// The Zia mark: a map pin with a lit home inside ("everyone's place, and the way home").
// One source for the app icon, the in-app logo, the landing page and the favicon.
// Geometry is on a 1024 grid, centred so it sits inside iOS and Android safe zones.
export const mark = {
  pin: 'M512 842 C436 748 286 628 286 452 A226 226 0 1 1 738 452 C738 628 588 748 512 842 Z',
  home: 'M512 360 L604 440 L604 536 L420 536 L420 440 Z',
  homeStroke: 26, // drawn with a round-joined stroke of the same colour to soften corners
  colors: {
    pin: '#FFF8EE',
    home: '#FF9A3D',
    tile: { light: ['#16A88D', '#0B6E5D'], dark: ['#1E2236', '#0C0D16'] },
    // the bare mark on a page, where there is no tile behind it
    onLight: '#0E8F79',
    onDark: '#5EE6C8',
  },
} as const;
