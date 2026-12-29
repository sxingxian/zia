// When the next trains come, where someone tells us: in Hong Kong the MTR and its Light Rail, by DATA.GOV.HK, and in London the
// Underground and the DLR, by Transport for London, through our server.
// It is asked only for the station that is open on the screen. Pure, tested in Node.
import type { BusLine, BusTimes, LonLat } from '@zia/shared';
import { coming, sorted, STALE, when } from '../bus/say.ts';
import type { Side } from './levels.ts';
import { station, waysAt, type Mark, type Rails, type Way } from './rails.ts';
import { stationsAt } from './times.ts';

// The stations as the MTR writes them in its lists, opendata.mtr.com.hk, 28 Dec 2026: its three letters and the name
const MTR = "AWEAsiaWorld-Expo;AIRAirport;TSYTsing Yi;KOWKowloon;HOKHong Kong;SUNSunny Bay;DISDisneyland Resort;LOWLo Wu;SHSSheung Shui;FANFanling;TWOTai Wo;TAPTai Po Market;UNIUniversity;FOTFo Tan;SHTSha Tin;TAWTai Wai;KOTKowloon Tong;MKKMong Kok East;HUHHung Hom;EXCExhibition Centre;ADMAdmiralty;LMCLok Ma Chau;CHWChai Wan;HFCHeng Fa Chuen;SKWShau Kei Wan;SWHSai Wan Ho;TAKTai Koo;QUBQuarry Bay;NOPNorth Point;FOHFortress Hill;TIHTin Hau;CABCauseway Bay;WACWan Chai;CENCentral;SHWSheung Wan;SYPSai Ying Pun;HKUHKU;KETKennedy Town;TIKTiu Keng Leng;YATYau Tong;LATLam Tin;KWTKwun Tong;NTKNgau Tau Kok;KOBKowloon Bay;CHHChoi Hung;DIHDiamond Hill;WTSWong Tai Sin;LOFLok Fu;SKMShek Kip Mei;PREPrince Edward;MOKMong Kok;YMTYau Ma Tei;HOMHo Man Tin;WHAWhampoa;WKSWu Kai Sha;MOSMa On Shan;HEOHeng On;TSHTai Shui Hang;SHMShek Mun;CIOCity One;STWSha Tin Wai;CKTChe Kung Temple;HIKHin Keng;KATKai Tak;SUWSung Wong Toi;TKWTo Kwa Wan;ETSEast Tsim Sha Tsui;AUSAustin;NACNam Cheong;MEFMei Foo;TWWTsuen Wan West;KSRKam Sheung Road;YULYuen Long;LOPLong Ping;TISTin Shui Wai;SIHSiu Hong;TUMTuen Mun;TUCTung Chung;LAKLai King;OLYOlympic;POAPo Lam;HAHHang Hau;TKOTseung Kwan O;LHPLOHAS Park;TSWTsuen Wan;TWHTai Wo Hau;KWHKwai Hing;KWFKwai Fong;LCKLai Chi Kok;CSWCheung Sha Wan;SSPSham Shui Po;JORJordan;TSTTsim Sha Tsui;OCPOcean Park;WCHWong Chuk Hang;LETLei Tung;SOHSouth Horizons".split(';').map((s) => [s.slice(0, 3), s.slice(3)] as const);
// and the stops of the Light Rail: a number, or two where it is one stop in two streets
const LIGHT = new Map("920 Sam Shing;265 Siu Lun;270 On Ting;280 Town Centre;295 Tuen Mun;60 Kin On;170 Shek Pai;160 San Wai;150 Leung King;140 Tin King;130 Kin Sang;120 Ching Chung;110 Kei Lun;100 Siu Hong;200 Ming Kum;1 Tuen Mun Ferry Pier;240 Siu Hei;250 Hoi Wong Road;260 Goodview Garden;70 Ho Tin;75 Choy Yee Bridge;230 Ngan Wai;300 Pui To;310 Hoh Fuk Tong;320 San Hui;330 Prime View;340 Fung Tei;50 Tsing Wun;40 Tsing Shan Tsuen;30 Lung Mun;20 Light Rail Depot;15 Butterfly;10 Melody Garden;80 Affluence;90 Tuen Mun Hospital;350 Lam Tei;360 Nai Wai;370 Chung Uk Tsuen;380 Hung Shui Kiu;390 Tong Fong Tsuen;400 Ping Shan;560 Shui Pin Wai;570 Fung Nin Road;580 Hong Lok Road;590 Tai Tong Road;600 Yuen Long;430 Tin Shui Wai;435 Tin Tsz;450 Tin Wu;455 Ginza;500 Tin Wing;510 Tin Yuet;520 Tin Sau;530 Wetland Park;540 Tin Heng;550 Tin Yat;480 Tin Fu;468 Chung Fu;460 Tin Shui;448 Locwood;445 Tin Yiu;275 Yau Oi;425 Hang Mei Tsuen;490 Chestwood;212.220 Tai Hing;180.190 Shan King".split(';').map((s) => [s.slice(s.indexOf(' ') + 1), s.split(' ')[0]!.split('.')] as const));
const SIGN = new Map(MTR.map(([sign, name]) => [name, sign]));
const NAME = new Map(MTR);

// What to ask our server about a station; empty: nobody tells
export function asks(cc: string, r: Rails, i: number): string[] {
  if (cc === 'GB') return (r.stations[i]![4] ?? []).filter((k) => k.startsWith('940GZZ')).slice(0, 3); // zia-maps, bus/rails_london.py
  if (cc !== 'HK') return [];
  const { name } = station(r, i), ways = waysAt(r, i), sign = SIGN.get(name);
  const lines = sign ? new Set(ways.filter((w) => w.kind === 'metro').map((w) => `T${w.no}-${sign}`)) : [];
  return [...lines, ...(ways.some((w) => w.kind === 'light') ? (LIGHT.get(name) ?? []).map((n) => `L${n}`) : [])];
}

// London says "Bank Underground Station" on the "Central" line; the map says "Bank" on the "Central line"
const plain = (s: string) => s.replace(/\s*\([^)]*\)|\bStation$/gi, '').replace(/['’.]/g, '').replace(/&/g, 'and').replace(/\s+/g, ' ').trim().toLowerCase();
export const isOf = (w: Mark | Way, no: string) => w.no === no || w.name === no || w.name === `${no} line`;
export type Row = { key: string; mark: Mark; to: string; note: string; first: string; then: string; way?: Way };
// The next trains, by line, where they go and platform. Null: too old to be called live
export function board(r: Rails, i: number, got: { times: BusTimes; at: number } | undefined, now: number): Row[] | null {
  if (!got || now - got.at > STALE) return null;
  const ways = waysAt(r, i);
  return sorted(Object.values(got.times).flat(), now).sort((a, b) => ways.findIndex((w) => isOf(w, a.no)) - ways.findIndex((w) => isOf(w, b.no))).flatMap((l: BusLine) => {
    const its = ways.filter((w) => isOf(w, l.no)), to = NAME.get(l.to) ?? l.to;
    if (!its[0]) return [];
    const way = wayOf(r, i, its, to);
    const { first, then } = when(l, now);
    return coming(l, now).length ? [{ key: `${l.no} ${l.to} ${l.says}`, mark: its[0], to: to === 'TSW Circular' ? 'Goes in a circle' : `To ${to}`, note: l.says ?? '', first, then, way }] : [];
  });
}
const wayOf = (r: Rails, i: number, its: Way[], to: string) => its.find((w) => w.stops.slice(w.stops.indexOf(i) + 1).some((s) => plain(r.stations[s]![0]) === plain(to))); // it may end before the line does
// Those of them that leave from one side of a platform. The way decides, not the number: the map may have an older one
export function ofSide(r: Rails, i: number, side: Side, times: BusTimes): BusLine[] {
  const ways = waysAt(r, i);
  return Object.values(times).flat().filter((l) => { const way = wayOf(r, i, ways.filter((w) => isOf(w, l.no)), NAME.get(l.to) ?? l.to); return !!way && side.ways.includes(way.id); });
}
// When the first train leaves that goes along these stops, for someone on the platform at `ready`; undefined: none is told
export function leaves(r: Rails, stops: LonLat[], times: BusTimes, ready: number): number | undefined {
  const [next, last] = [stops[1]!, stops.at(-1)!].map((p) => stationsAt(r, p));
  const all = stationsAt(r, stops[0]!).flatMap((i) => Object.values(times).flat().flatMap((l) => {
    const way = wayOf(r, i, waysAt(r, i).filter((w) => isOf(w, l.no)), NAME.get(l.to) ?? l.to), rest = way?.stops.slice(way.stops.indexOf(i) + 1) ?? [];
    const end = rest.findIndex((s) => plain(r.stations[s]![0]) === plain(NAME.get(l.to) ?? l.to));
    return next!.includes(rest[0]!) && rest.slice(0, end + 1).some((s) => last!.includes(s)) ? l.times.map((t) => t.at).filter((x) => x >= ready) : [];
  }));
  return all.length ? Math.min(...all) : undefined;
}
