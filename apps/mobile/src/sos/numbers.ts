// Whom to call in an emergency, by country. Inside the app, so it works without internet.
//
// Every number here was given by a government (the British travel advice for that country, gov.uk/foreign-travel-advice/…/getting-help;
// for the European Union its own page on 112; for Britain gov.uk/guidance/999-and-112…; for Indonesia's 119 its ministry of
// health; for Malaysia malaysia.gov.my on MERS 999) AND by one of the two lists phones use (Android's ecc/input/eccdata.txt, Google's libphonenumber). Read 27 Dec 2026.
// A country or a service that did not pass is left out, and Zia says so: no number is better than a wrong one.
import { byCode, groupOf } from '../maps/countries.ts';

// ambulance, fire, police. '-': not checked
const TABLE: [string, string][] = [
  ['112 112 112', 'AT BE BG CY CZ DE DK EE ES FI FR GE GR HR HU IE IN IS IT KW LT LU LV MT NL PL PT RO RU SE SI SK TR TZ ZA'],
  ['999 999 999', 'BD BH GB GH HK KE MO MY QA'],
  ['911 911 911', 'CA FJ JO MX PH SA US'],
  ['103 101 102', 'KZ MN UA UZ'],
  ['119 119 110', 'JP TW'],
  ['- - 119', 'LK'],
  ['- 116 105', 'PE'],
  ['000 000 000', 'AU'],
  ['101 102 100', 'IL'],
  ['102 101 100', 'NP'],
  ['102 118 119', 'MV'],
  ['107 100 911', 'AR'],
  ['110 115 112', 'TL'],
  ['111 110 112', 'PG'],
  ['111 111 111', 'NZ'],
  ['1122 1122 15', 'PK'],
  ['113 110 112', 'NO'],
  ['114 115 999', 'MU'],
  ['115 114 113', 'VN'],
  ['119 112 110', 'ID'],
  ['119 118 117', 'KH'],
  ['119 119 112', 'KR'],
  ['1195 1190 1191', 'LA'],
  ['120 119 110', 'CN'],
  ['123 119 123', 'CO'],
  ['123 180 122', 'EG'],
  ['127 128 112', 'AL'],
  ['131 132 133', 'CL'],
  ['144 118 117', 'CH'],
  ['150 150 190', 'MA'],
  ['1669 199 191', 'TH'],
  ['190 198 197', 'TN'],
  ['192 191 199', 'MM'],
  ['192 193 190', 'BR'],
  ['194 193 192', 'RS'],
  ['991 995 993', 'BN'],
  ['995 995 999', 'SG'],
  ['998 997 999', 'AE'],
  ['9999 9999 9999', 'OM'],
];
const byCountry = new Map(TABLE.flatMap(([n, codes]) => codes.split(' ').map((c) => [c, n.split(' ')] as const)));
// the police by text message, for when it is not safe to talk (Singapore Police Force)
const TEXT: Record<string, string> = { SG: '70999' };
const WHAT = ['ambulance', 'fire', 'police'];

export type Line = { what: string; number: string; text?: true };
const upper = (s: string) => s[0]!.toUpperCase() + s.slice(1);

// "US-NY" is a map of its own, and calls the same numbers as the rest of its country
export function numbers(code: string): Line[] {
  const cc = code.slice(0, 2);
  const lines = new Map<string, string[]>();
  byCountry.get(cc)?.forEach((n, i) => { if (n !== '-') lines.set(n, [...(lines.get(n) ?? []), WHAT[i]!]); });
  return [
    ...[...lines].map(([number, w]) => ({ number, what: upper(w.length < 2 ? w[0]! : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`) })),
    ...(TEXT[cc] ? [{ what: 'Text the police', number: TEXT[cc], text: true as const }] : []),
  ];
}
// Two at most, for the screens where every second counts
export function quick(code: string): Line[] {
  const n = byCountry.get(code.slice(0, 2)) ?? [];
  if (n[0] && n[0] !== '-' && n[0] === n[2]) return [{ what: 'Emergency', number: n[0] }];
  return [['Ambulance', n[0]], ['Police', n[2]]].flatMap(([what, number]) => (number && number !== '-' ? [{ what: what!, number }] : []));
}

export type Where = { code: string; name: string; abroad: boolean };
// The home country, or the one the person is in now when that is another: its numbers are the ones that work there
export function where(home: string | null | undefined, now: string | null | undefined): Where | null {
  const code = now ?? home;
  if (!code) return null;
  return { code, name: groupOf(code)?.name ?? byCode.get(code)?.name ?? code, abroad: !!home && home.slice(0, 2) !== code.slice(0, 2) };
}
