// What the comparison says about others. Each word of it was read on the pages in `sources`: read them again, and change
// `checked`, before changing anything here. "Not listed" means that we did not find it there, not that it does not exist.
export const checked = '28 December 2026';
export type Has = 'yes' | 'part' | 'no';
type Cell = [Has, string];
export const apps = ['Zia', 'Life360', 'WhatsApp', 'FamilyWall', 'Cozi'] as const;
const none: Cell = ['no', 'Not listed'];

export const gaps: [what: string, ...Cell[]][] = [
  ['Live family map', ['yes', 'Free, in 3D'], ['yes', 'Free'], ['part', '15 minutes to 8 hours at a time'], ['part', 'Premium only'], none],
  ['SOS to the whole family', ['yes', 'Free'], ['yes', 'Free. Emergency dispatch costs extra'], none, none, none],
  ['Chat locked end to end', ['yes', 'Always'], ['part', 'Has chat, no such lock listed'], ['yes', 'Always'], ['part', 'Has chat, no such lock listed'], ['no', 'No chat listed']],
  ['One shared calendar', ['yes', 'Free'], none, ['part', 'Events inside a group chat'], ['yes', 'Free'], ['yes', 'Free']],
  ['Photos where they happened', ['yes', 'Pinned on the map'], none, ['part', 'Photos in the chat'], ['part', 'A family gallery'], none],
  ['Notes for everyone', ['yes', 'Write, draw, tick off'], none, none, ['part', 'Shared lists'], ['part', 'Shared lists']],
  ['Bus times and shared rides', ['yes', 'In five places so far'], none, none, none, none],
  ['No ads, no selling where you are', ['yes', 'Never'], ['no', 'May share exact places with partners'], ['part', 'Ads in the Updates tab, not in chats'], ['part', 'Its App Store label lists tracking'], ['no', 'Ads in the free plan']],
];
// It would not be fair to leave these out
export const ahead: [what: string, ...Cell[]][] = [
  ['Updates while the app is closed', ['no', 'Planned, needs Google’s approval'], ['yes', 'Yes'], ['part', 'Not stated where we looked'], ['yes', 'Yes'], ['no', 'No location listed']],
  ['Notices a car crash', ['no', 'No'], ['yes', 'Yes'], none, none, none],
  ['On iPhone', ['no', 'After Android'], ['yes', 'Yes'], ['yes', 'Yes'], ['yes', 'Yes'], ['yes', 'Yes']],
];
export const sources: [app: string, ...[name: string, url: string][]][] = [
  ['Life360', ['plans', 'https://www.life360.com/plans-pricing-ap'], ['SOS', 'https://support.life360.com/hc/en-us/articles/23053474049687'], ['privacy policy', 'https://legal.corp.life360.com/hc/en-us/articles/16038777217175'], ['App Store', 'https://apps.apple.com/us/app/-/id384830320']],
  ['WhatsApp', ['live location', 'https://blog.whatsapp.com/share-your-live-location'], ['how long it lasts (TechRadar)', 'https://www.techradar.com/how-to/how-to-share-location-on-whatsapp'], ['events', 'https://faq.whatsapp.com/3313983622238973/'], ['ads (Engadget)', 'https://www.engadget.com/apps/whatsapp-has-ads-now-but-only-in-the-updates-tab-144829657.html']],
  ['FamilyWall', ['Premium', 'https://support.familywall.com/en/support/solutions/articles/47001239196-what-is-included-in-familywall-premium-'], ['App Store', 'https://apps.apple.com/us/app/id496889629']],
  ['Cozi', ['plans', 'https://www.cozi.com/compare-plans/'], ['App Store', 'https://apps.apple.com/au/app/id407108860']],
];
