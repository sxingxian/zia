import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, AppState, BackHandler, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Canvas, type CanvasRef } from 'react-native-webgpu';
import { BUS_COUNTRIES, BUS_PLANNED, type BusLine, type LonLat } from '@zia/shared';
import { noticing, useNoticed } from '../bus/noticing';
import { along, stopAt, approach, way as busWay } from '../bus/ride';
import { BEHIND, from as onFrom, onto } from '../bus/drive';
import { rider, useRider, wayOf } from '../bus/rider';
import { atStop, coming, nearest, nearing, rowOf, soon, sorted, STALE, type Nearing } from '../bus/say';
import { bus, useBus } from '../bus/store';
import { codeOf } from '../rails/kept';
import { dots, inSight, near as stationsNear, same, SEEN_FROM, station as stationOf } from '../rails/rails';
import { StationSheet } from '../rails/Station';
import { rails, useRails } from '../rails/store';
import type { Saved } from '../rails/kept';
import { BACKGROUND } from '../background';
import { avatarOf } from '../family/avatars';
import { useClosed } from '../family/closedStore';
import { bearing, far, isOld, list, nameOf, paused, plate, shown as seenHow, status } from '../family/say';
import { families, spotOf as placeOf } from '../events/events';
import { making as event1, useMaking } from '../events/store';
import { Mark, SpacesSheet } from '../family/Spaces';
import { family, pickSpace, useFamily, useNow, useSpace } from '../family/store';
import { byCode, countryAt, full, hasFlat, landing as landAt, type Listed } from '../maps/countries';
import { maps, useMaps } from '../maps/maps';
import { stateAt } from '../maps/states';
import { km, made, spot, unproject, type Manifest } from '../maps/pack';
import { BUILD } from '../version';
import { useTheme } from '../theme';
import { areaToSearch, roadsFor, type Area } from '../roads/roads';
import { canRoute, roads, spotName, trip, useRoads, useTrip } from '../roads/store';
import type { Goal } from '../roads/trip';
import { drawn as drawnWay, rideOf } from '../roads/rides';
import { heading, point } from '../roads/way';
import { SosSheet, SosTop } from '../sos/Alarm';
import { SosButton } from '../sos/SosButton';
import { useBar, useNoBar } from '../TabBar';
import { P } from '../paths';
import { column, fitting, GAP } from './arrange';
import { useAlarms } from '../sos/store';
import { AlarmAsk, useAlarmAsk } from '../sos/AlarmAsk';
import { files } from '../moments/files';
import { draft, picture, useDraft, useMoments } from '../moments/store';
import { mayChat } from '../things/chat';
import { useChat, useUnread } from '../things/store';
import { TRIAL } from '../trial';
import { Row, TextButton } from '../ui';
import { onRoad, road } from '../bus/timetable';
import { BUS_PATH, NearSheet, NoBuses, PostSheet, StopSheet } from './BusSheets';
import { ChooseWay, GetRoads, NextTurn, OnTheWay, Save, There, useReady, wayNote } from './DirectionSheets';
import { PlayWay } from './PlayWay';
import { FindPlace, useKeyboard } from './FindPlace';
import { Arriving, Below, Edge, NewMap, OnMyMap, Opening, PlaceSheet, Sheet, SlowMap, Update } from './Sheets';
import { awaited, updates } from '../maps/engine';
import { isSlow, watchSpeed } from '../maps/fit';
import { HomeCard } from './HomeCard';
import { ShareLine } from '../trips/Sharing';
import { Face, FarAway, OnlyWhileOpen, otherApp, PauseSheet, PersonCard } from './FamilySheets';
import { BoardSheet, RideCard } from './RideSheets';
import { tiles } from '../flat/disk';
import FlatMap from '../flat/FlatMap';
import { gestures } from './gestures';
import { space as earthPictures } from '../maps/space';
import { Names, type Moved } from './Names';
import type { Placed } from './people';
import type { MapScene, Seen } from './scene';
import { SHOT } from './prints';
import { shownOn } from './shown';
import type { Sign } from './signs';
import { called, stopOf } from './taps';
import type { Spot } from './sky';
import { unpack } from './unpack';

const SETTLE = 700; // ms the view has to rest before anything downloads
const LOOK = 5_000; // ms: how often to see whether the map stayed empty
const AWAY = 1_500; // metres to move on before asking again after "Stop"
const PAINT: Record<string, number> = { SG: 0x5aa82e, other: 0x0e8f79 }; // of the buses there
const KEYS = new Set(['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', '+', '=', '-', '_', 'shift']);
const HANDS = 8_000; // ms the map stays where fingers put it, before it follows the way again
const SHOTS = 40, SHOTS_FROM = 60_000; // as many photos on the map at most, and none from higher up
const STOPS_FROM = 2_500; // camera distance, metres: from higher up the bus stops would cover the map
const BUSES_FROM = 8_000; // and as high as it goes by itself to have the next buses in view: some 2 km of road

// Asked at every move along an edge, so remembered for about each kilometre
const known = new Map<string, Listed | null>();
function nearby(at: Spot) {
  const k = `${at.lon.toFixed(2)},${at.lat.toFixed(2)}`;
  let x = known.get(k);
  if (x === undefined) { if (known.size > 500) known.clear(); known.set(k, (x = countryAt(at))); }
  return x;
}

export default function FamilyMap() {
  const s = useMaps();
  const [flat] = useState(s.prefs.look === 'flat'); // the 2D map; with another one this starts anew (app/(app)/(tabs)/map.tsx)
  const { c, fonts, radius } = useTheme();
  const inset = useSafeAreaInsets();
  const canvas = useRef<CanvasRef>(null);
  const area = useRef<ComponentRef<typeof View>>(null);
  const size = useRef({ width: 1, height: 1 });
  const [laid, setLaid] = useState(false);
  const live = useRef<MapScene | null>(null);
  const [scene, setScene] = useState<MapScene | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [life, setLife] = useState(0); // counts up when the 3D map starts anew
  const [empty, setEmpty] = useState(false); // nothing shows, and all that Zia can do about it was tried
  const [cc, setCc] = useState(s.home!); // the country in the middle
  const [base, setBase] = useState(s.home!); // the one opened first: its map is what places are measured on
  const [edge, setEdge] = useState<{ country: Listed; at: Spot } | null>(null); // the map ends at this country
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [view, setView] = useState<Seen | null>(null);
  const [stopped, setStopped] = useState<{ x: number; y: number } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [fps, setFps] = useState('');
  const [under, setUnder] = useState<Listed | null>(null); // the country in the middle of the globe
  const [space, setSpace] = useState(false);
  const [dark, setDark] = useState(false);
  const [veil] = useState(() => new Animated.Value(0)); // covers the change between map and globe
  const [placed, setPlaced] = useState<Placed[] | null>(null); // where people stand on the screen, while the map rests
  const moved = useRef<Moved | null>(null); // hears of it with every picture drawn
  const nameAt = useRef<((x: number, y: number) => string | undefined) | null>(null); // whose name lies under a finger
  const [picked, setPicked] = useState<string | null>(null);
  const [follow, setFollow] = useState(false);
  const [buses, setBuses] = useState(false); // the bus stops are shown
  const [tapped, setTapped] = useState(false); // only because a stop of the map was tapped: with its card all of that goes
  const [halt, setHalt] = useState<Goal | null>(null); // that stop, until the one with its times is found
  const [lineRow, setLineRow] = useState<string | null>(null); // the bus chosen at the open stop
  const [boarding, setBoarding] = useState<BusLine | null>(null); // asked whether they are on it
  const [plain, setPlain] = useState(false); // the usual card in place of the ride
  const [hiding, setHiding] = useState(false); // the card that says what this map shows
  const [photo1, setPhoto1] = useState<string>(); // a photo they came to see: shown even while photos are hidden
  const [sheet, setSheet] = useState(0); // how high the card at the bottom is, without the buttons above it
  const busy = useRef(false);
  const middle = useRef<Spot>({ lon: 0, lat: 0 });
  const landing = useRef<Spot | null>(null); // where to come down once the country's map is open
  const country = s.countries[cc];
  const onPhone = useRef(s.countries);
  onPhone.current = s.countries;

  const front = useIsFocused();
  const [begun, setBegun] = useState(front); // has been in front once: until then nothing is drawn, so a phone never draws this behind the globe of the first download
  if (front && !begun) setBegun(true);
  // --- the family ---
  const f = useFamily();
  const now = useNow();
  const { space: asked, sos: whose, who: wanted, find: sought, at: goal, photo: ofPhoto, n: again } = useLocalSearchParams<{ find?: string; at?: string; photo?: string; space?: string; sos?: string; who?: string; n?: string }>();
  useEffect(() => { if (asked) pickSpace(asked); }, [asked, whose]);
  const group = useSpace();
  const [switching, setSwitching] = useState(false);
  const people = (group && f.people[group.id]) || [];
  const chosen = people.find((p) => p.id === picked);
  // someone needs help: that comes before everything else here. The one that was tapped, or the newest
  const all = useAlarms();
  const alarm = all.find((a) => a.person.id === whose) ?? all[0];
  const help = !!alarm && alarm.sos.ended === null;
  useEffect(() => { if (alarm && alarm.space !== group?.id) pickSpace(alarm.space); }, [alarm?.sos.id, group?.id]);
  const askAlarm = useAlarmAsk();
  // sharing while Zia is closed: everyone who shares is asked once for each family
  const shut = useClosed();
  const myself = BACKGROUND && shut.ready ? people.find((p) => p.id === f.me && p.sharing) : undefined;
  const toAsk = !!myself && f.allowed === true && !shut.asked.includes(group!.id);
  // never over another screen, such as the download of the first map
  useEffect(() => { if (toAsk && front) router.push(`/family/closed?space=${group!.id}`); }, [toAsk && front, group?.id]);
  const at = chosen?.place ?? null;
  // the country's name for those who are not where home is
  const abroad = (p: { place: Spot | null }) => { const c0 = p.place && countryAt(p.place); return c0 && c0.code !== s.home ? c0 : undefined; };
  const says = (id: string) => { const p = people.find((q) => q.id === id)!; return status(p, placeOf(group!), now, abroad(p)?.name); };
  const many = Object.keys(s.countries).length;
  const shas = Object.keys(s.blocks);
  const arrived = Object.keys(s.countries).filter((x) => s.countries[x]!.whole); // newer maps, ready to be shown
  const [kept, setKept] = useState(''); // "Later"
  useEffect(() => { void maps.view(true); void maps.check(); return () => void maps.view(false); }, []);

  useEffect(() => { if (!flat) void tiles.forget(); }, []); // the 2D map was changed for this one
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [hears] = useState(() => ({ // what both kinds of map tell
    onView: (v: Seen) => { clearTimeout(settling.current); settling.current = setTimeout(() => { setView(v); setCc(v.cc); }, SETTLE); },
    closed: (at: Spot) => { const x = nearby(at); return !!x && !onPhone.current[x.code]?.version; },
    onEdge: (at: Spot) => { const x = nearby(at); if (x) setEdge((e) => (e?.country === x ? e : { country: x, at })); },
    onDark: setDark,
    onPlaced: setPlaced,
    onTap: (x: number, y: number) => tapRef.current(x, y),
    onHold: (x: number, y: number) => void holdRef.current(x, y),
    onHands: () => { hands.current = Date.now(); void maps.moved(); },
    onStart: (m: MapScene | null) => { live.current = m; setScene(m); if (!m) clearTimeout(settling.current); },
  }));
  useEffect(() => {
    let gone = false;
    if (flat || !laid || !begun) return; // a tab has no size at first
    const context = canvas.current?.getContext('webgpu');
    if (!context) return setFailed('This phone can’t draw the 3D map. Everything else in Zia works.');
    const light = maps.get().prefs.look === 'light';
    const speed = watchSpeed(() => { if (!light) void maps.slowDay(new Date().toDateString()); });
    const began = import('./scene').then(({ startScene }) => startScene(context, { // three.js is big, and the 2D map does without
      light,
      read: (a) => maps.read(a.sha256),
      spoiled: (a) => maps.spoiled(a.sha256),
      unpack,
      ...hears,
      onLost: () => { if (!gone && lives.current++ < 3) restart(); else if (!gone) setFailed('The 3D map stopped on this phone. Everything else in Zia works.'); },
      // two states' maps both show the strip along their border
      owns: (code, at) => { const x = code.startsWith('US-') ? stateAt(at) : undefined; return !x || x === code || !onPhone.current[x]?.version; },
      onLeave: () => void leave(),
      onLand: () => landRef.current(),
      onGlobe: (at) => { middle.current = at; setUnder(countryAt(at)); },
      sharp: earthPictures,
      onMoved: (...all) => moved.current?.(...all),
      onSpeed: (n, work) => { speed(n); if (TRIAL) setFps(`${Math.round(n)} frames a second, ${work.toFixed(1)} ms code`); },
    }));
    began.then(
      (m) => { if (gone) m.stop(); else { live.current = m; setScene(m); } },
      (e) => { console.warn('map:', e); if (!gone) setFailed('The 3D map couldn’t start on this phone. Everything else in Zia works.'); },
    );
    return () => { gone = true; clearTimeout(settling.current); live.current?.stop(); live.current = null; setScene(null); };
  }, [laid, begun, life]);
  const lives = useRef(0);
  function restart() { setFailed(null); setEmpty(false); setSpace(false); setLife((n) => n + 1); }
  // Zia is in front again
  const woke = useRef(() => {});
  woke.current = () => { lives.current = 0; if (failed && !flat) restart(); else live.current?.again(); };
  useEffect(() => { const sub = AppState.addEventListener('change', (to) => { if (to === 'active') woke.current(); }); return () => sub.remove(); }, []);
  // The map must never stay empty without a word: look again at the files, then start it anew, then say so
  const idle = useRef(false);
  idle.current = front && !space && !stopped && !failed && !awaited(s, true);
  useEffect(() => {
    if (!scene) return;
    let n = 0;
    const t = setInterval(() => {
      if (!idle.current || AppState.currentState !== 'active' || !scene.empty()) { n = 0; if (!scene.empty()) setEmpty(false); return; }
      n++;
      if (n === 2) { console.warn('map: empty'); scene.again(); void maps.wake().catch(() => undefined); setView((v) => v && { ...v }); }
      if (n === 5) { if (life) setEmpty(true); else restart(); }
    }, LOOK);
    return () => clearInterval(t);
  }, [scene]);
  const news = Object.entries(useUnread()).some(([id, n]) => n && id !== group?.id); // in another family
  useEffect(() => scene?.rest(!front), [scene, front]);

  useEffect(() => {
    let gone = false;
    maps.manifest(base).then((m) => { if (!gone) setManifest(m); }, (e) => { console.warn('map:', e); if (!gone) setFailed('This map couldn’t be opened. Remove it and download it again.'); });
    return () => { gone = true; };
  }, [base, s.countries[base]?.version, life]);

  // the other countries on the phone lie beside it
  const held = Object.entries(s.countries).flatMap(([code, k]) => (k.version ? [`${code} ${k.version}`] : [])).join();
  useEffect(() => {
    let gone = false;
    if (!scene || !manifest) return;
    // one that cannot be read says so when it is opened
    void Promise.all(Object.keys(onPhone.current).map((code) => maps.manifest(code).catch(() => null))).then((all) => { if (!gone) scene.beside(all.filter((m) => !!m)); });
    return () => { gone = true; };
  }, [scene, manifest, held]);

  // where each town of this country is on the map, to name what is in the middle
  const towns = useMemo(() => {
    if (!manifest) return [];
    return [...(country?.places ?? []), ...(byCode.get(cc)?.towns ?? [])].map((t) => ({ name: t.name, at: spot(manifest, t) }));
  }, [manifest, cc]);

  useEffect(() => {
    const home = s.countries[base]?.places[0];
    if (!scene || !manifest || manifest.country !== base || !home) return;
    setView(null);
    setCc(base);
    setEdge(null);
    setStopped(null);
    scene.open(manifest, ...spot(manifest, landing.current ?? home), shas, !!landing.current);
    if (landing.current) arrive();
  }, [scene, manifest]);

  useEffect(() => scene?.have(shas), [scene, shas.length, s.got]);

  // --- directions ---
  const b = useBus();
  const t = useTrip();
  const helping = help && t.goal?.person === alarm.person.id; // on the way to them
  const way = t.ways[t.mode] ?? null;
  const [want, setWant] = useState<{ goal?: Goal; area: Area } | null>(null); // the roads have to come first
  const [more, setMore] = useState(false); // all of the map's buttons, not only the ones used most
  const [playing, setPlaying] = useState(false); // the way as a film, on the whole map
  const film = playing && !!way && !t.going && !t.there;
  const [seeking, setSeeking] = useState<Area | null>(null); // looking for a place by name
  const [pin, setPin] = useState<Spot | null>(null); // held under a finger, until its name is known
  const hands = useRef(0); // when a finger was last on the map
  useEffect(() => { void roads.open(); return () => { trip.close(); void maps.check(); }; }, []);
  const roadsHeld = useRoads().held;
  const areaHere = (...places: Spot[]) => (canRoute ? roadsFor(places, roadsHeld) : undefined);
  // the card that asked for the way comes back when they change their mind
  const cameFrom = useRef<{ train: Saved | null; stop: string | null; halt: Goal | null; buses: boolean; tapped: boolean } | null>(null);
  function backToCard() {
    const c0 = cameFrom.current;
    cameFrom.current = null;
    if (!c0) return;
    setBuses(c0.buses); setTapped(c0.tapped); setHalt(c0.halt); bus.pick(c0.stop); rails.pick(c0.train);
  }
  function dropStop() {
    bus.pick(null); setHalt(null); setTapped(false);
    if (tapped) setBuses(false);
  }
  function goTo(goal: Goal) {
    const from = f.here ?? people.find((p) => p.id === f.me)?.place;
    const area = areaHere(goal, ...(from && !TRIAL ? [from] : []));
    if (!area) return otherApp(goal);
    cameFrom.current = goal.person ? null : { train: rails.get().picked, stop: bus.get().picked, halt, buses, tapped };
    setFollow(false); setBuses(false); dropStop(); rails.pick(null); setSeeking(null); setHiding(false);
    if (!goal.person) setPicked(null);
    if (space) { const to = landAt(goal, s.countries, Infinity); if (to) void land(to.code, to.at); } // from the globe down to it
    setWant({ goal, area });
  }
  // roads that would have to be downloaded first are no help now
  const spotOf = alarm?.person.place;
  const ways = !!spotOf && !failed && ((x) => !!x && !!roadsHeld[x.code])(areaHere(spotOf, ...(f.here && !TRIAL ? [f.here] : [])));
  useReady(want, (goal) => {
    if (goal) void trip.open(goal, TRIAL || !f.here ? null : f.here); else setSeeking(want!.area);
    setWant(null);
  });
  const looking = view && manifest ? (([lon, lat]) => ({ lon, lat }))(unproject(manifest.origin, view.x, view.y)) : null;
  function seek() {
    show(null); showBuses(false);
    setWant({ area: areaToSearch(space ? middle.current : looking, !space && !!view && view.distance < 25_000, f.here ?? people.find((p) => p.id === f.me)?.place ?? null, roadsHeld) });
  }
  const holdRef = useRef(async (_x: number, _y: number) => {});
  holdRef.current = async (x, y) => {
    if (!space && (scene?.hit(x, y) || scene?.hitShot(x, y)?.length || scene?.hitStop(x, y) || nameAt.current?.(x, y))) return tapRef.current(x, y); // a finger that stayed a little long
    const spot1 = !placing && !t.goal && !want && !seeking && !pin ? scene?.at(x, y) : null;
    if (!spot1 || !areaHere(spot1)) return;
    setPin(spot1);
    goTo({ ...spot1, name: await spotName(spot1) });
    setPin(null);
  };
  const rides = t.goal ? way?.rides : undefined;
  const riding1 = rides && rideOf(way, t.leg); // the ride they are on, or go to
  const byBus = riding1 && !riding1.train ? riding1 : undefined;
  const [tells, setTells] = useState(false); // the family sees the ride once they are on the bus
  useEffect(() => { setTells(false); }, [t.goal === null]);
  const seen1 = people.some((p) => p.id === f.me && p.sharing && !paused(p, now));
  const aboard = !!byBus && t.leg % 2 === 1;
  const fast = t.mode === 'drive' || t.leg % 2 === 1; // sees further ahead
  useEffect(() => {
    if (!aboard || !tells || !byBus || !b.routes) return;
    const [no, dir, from] = [byBus.no, byBus.dir, byBus.stops[0]!.code];
    rider.start({ cc: byBus.cc, no, from, off: byBus.stops.at(-1)!.code }, busWay(b.routes, b.stops, { no, dir }, from));
  }, [aboard, t.leg]);
  function endTrip() { const only = !t.going && !t.there; setPlaying(false); trip.close(); scene?.north(); if (only) backToCard(); else cameFrom.current = null; }
  function dropRoads() { void roads.stop(); setWant(null); backToCard(); }
  // where the person shares that they are; nothing new once they pause
  const met = people.find((p) => p.id === t.goal?.person)?.place;
  useEffect(() => { if (met) trip.follow(met); }, [met?.lon, met?.lat, t.goal?.person]);
  const typing = useKeyboard(), bar = useBar(true);
  const planning = !!t.goal && !t.going && !t.there; // choosing a way: only the way is on the map, and no bar below
  useNoBar(planning);
  const below = bar || typing + 12; // on the bottom bar, or on the keyboard while someone types
  const covered = sheet && sheet + below; // by the card at the bottom
  const sosHere = !f.ready || !!families(f.spaces).length; // as SosButton: nobody to tell, no button
  const lane = way && (way.line ?? way); // as drawn: in the lane or on the pavement, and the person with it
  const onWay = t.going && lane ? point(lane, t.along) : null;
  useEffect(() => { // on the way: from behind, along the next stretch; far enough ahead that a small kink does not swing the map
    if (!scene || !manifest || !way || !lane || !onWay || Date.now() - hands.current < HANDS) return;
    const [x, y] = spot(manifest, onWay);
    const ahead = t.along < way.metres - 5 ? { turn: (-heading(onWay, point(lane, t.along + (fast ? 80 : 50))) * Math.PI) / 180 } : {};
    scene.fly({ x, y, distance: riding1?.train && fast ? 1_400 : fast ? 420 : 230, tip: 0.12, clear: true, ...ahead });
  }, [scene, manifest, way, t.going, t.along]);
  function whole(points: Spot[], least: number) { // where all of them are in view, from above
    const all = points.map((p) => spot(manifest!, p));
    const [xs, ys] = [all.map((p) => p[0]), all.map((p) => p[1])];
    const [w, e, s0, n] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // inside what the card, the bar and the buttons leave free; a metre at this distance is this many points (45 degrees of view)
    const { width, height } = size.current;
    const metre = height / (2 * Math.tan(Math.PI / 8));
    const free = { across: width - 200, up: Math.max(80, height - covered - inset.top - 200) };
    return { x: (w + e) / 2, y: (s0 + n) / 2, distance: Math.max(least, ((n - s0) * metre) / free.up, ((e - w) * metre) / free.across), turn: 0, tip: -0.5 };
  }
  useEffect(() => { // before it: all of it
    if (!scene || !manifest || space || !way || film || t.going || t.there) return;
    scene.fly(whole(way.points, 400));
  }, [scene, manifest, space, way, film, t.going, covered]);

  const crowd = manifest ? shownOn(people, !!s.prefs.hideFamily || planning, [f.me, picked, t.goal?.person]).flatMap((p) => {
    const at1 = p.id === f.me && t.goal ? onWay ?? t.here ?? p.place : p.place;
    if (!at1) return [];
    const [x, y] = spot(manifest, at1);
    return [{ id: p.id, x, y, avatar: avatarOf(p), old: isOld(p, now), picked: p.id === picked, sos: p.sos?.ended === null && !p.sos.practice }];
  }) : [];
  useEffect(() => scene?.people(crowd), [scene, JSON.stringify(crowd)]);

  useEffect(() => { if (scene && covered) scene.cover(inset.top + (t.going ? 130 : 72), covered); }, [scene, covered, t.going, inset.top]);

  // --- the trains ---
  const tr = useRails();
  const lines = tr.cc === codeOf(cc) ? tr.rails : null;
  useEffect(() => { if (!space) void rails.open(cc); }, [cc, space]);
  const platform = lines && tr.picked && tr.picked.cc === tr.cc ? same(lines, tr.picked, tr.picked.name) : null;
  const spotNow = !!lines && platform !== null ? stationOf(lines, platform) : null;
  const train = spotNow ?? (tr.picked?.cc === codeOf(cc) ? tr.picked : null); // the open station, also while its lines are not here
  useEffect(() => () => rails.pick(null), []);

  // --- the buses ---
  const hasBuses = BUS_COUNTRIES.includes(cc) || BUS_PLANNED.includes(cc);
  const riding = buses && hasBuses && !space;
  const training = buses && !!lines && !space;
  const stop = riding && !train ? b.stops.find((x) => x.code === b.picked) : undefined;
  const mine = f.here ?? people.find((p) => p.id === f.me)?.place ?? null;
  const byMe = !!mine && !!looking && km(mine, looking) < 1; // looking at where this phone is
  const around = byMe ? mine : looking;
  const [lon, lat] = [around?.lon.toFixed(2), around?.lat.toFixed(2)]; // about 1 km
  useEffect(() => { if (riding) { if (around) bus.around(around); void bus.open(cc); } }, [riding, cc, lon, lat]);
  const near = riding && around && !train ? nearest(b.stops, around, 3).map((n) => n.stop.code) : [];
  // the times of the next bus are shown; of a later one only once they walk to its stop, as nobody else is to know where they go
  const next1 = t.goal && (t.going ? byBus : t.ways.bus?.rides?.[0]);
  const first = next1 && !next1.train && t.leg % 2 === 0 ? next1.stops[0]!.code : undefined;
  const watched = t.goal ? (first ? [first] : []) : stop ? [stop.code] : near;
  useEffect(() => bus.watch(watched), [watched.join(), b.cc]);
  useEffect(() => () => bus.watch([]), []);
  // the bus whose way is shown: the chosen one, or the next to come
  const ticks = useNow(stop ? 10_000 : 30_000); // the card and the map say the same minutes
  const here1 = stop ? sorted(b.times[stop.code]?.lines ?? [], ticks) : [];
  const line = here1.find((l) => rowOf(l) === lineRow) ?? [...here1].sort((x, y) => coming(x, ticks)[0]!.at - coming(y, ticks)[0]!.at)[0];
  useEffect(() => { setLineRow(null); setBoarding(null); }, [stop?.code]);
  // the next few buses to it, where they are; of the chosen line alone once one was tapped. A place too old to be called live is not shown
  const only = line && rowOf(line) === lineRow ? lineRow : null;
  const seenBuses = useRef<Nearing[]>([]);
  const told = stop && b.times[stop.code];
  const arriving = useMemo(() => (seenBuses.current = told && ticks - told.at < STALE ? nearing(told.lines, ticks, only, seenBuses.current) : []), [told, ticks, only]);
  useEffect(() => { if (stop) void bus.route(); }, [stop?.code]);

  // --- someone's ride ---
  const own = useRider();
  const { found } = useNoticed(); // Zia thinks they are on a bus; asked once nothing else is open
  const asking = !t.goal && !want && !chosen && !stop && !space && countryAt(found?.way.stops[0] ?? { lon: 0, lat: 0 })?.code === cc ? found : null;
  useEffect(() => { if (asking && mine && manifest) fly(mine); }, [asking?.on, asking && mine, !!manifest]); // and stays with them until they answer
  // on this phone it is known before the family's room says so
  const ride = chosen?.id === f.me ? (own.ride ? { ...own.ride, at: now } : chosen?.ride) : chosen?.ride;
  const comes = line && arriving.find((x) => x.row === rowOf(line)); // the next one of the line shown
  const track = useMemo(() => {
    const to = !asking && !ride && stop && line && comes && b.routes ? approach(b.routes, b.stops, line, stop.code, comes.place) : null;
    if (to) return { stops: [], road: null, driven: -1, at: null, off: null, comes: { ...to, place: comes!.place, was: comes!.was } };
    const w = asking ? asking.way : ride ? (chosen!.id === f.me && own.way) || wayOf(ride) : stop && line && b.routes ? busWay(b.routes, b.stops, line, stop.code) : null;
    if (!w) return null;
    const drawn = (stops: typeof w.stops) => (w.road ? onRoad(road(w.road), stops) : null);
    if (asking && mine) return { stops: w.stops, road: drawn(w.stops), driven: along(w, mine, 1).next - 1, at: mine, off: null };
    if (!ride) return { stops: w.stops, road: drawn(w.stops), driven: -1, at: null, off: null };
    const next = stopAt(w, ride.next) ?? 1;
    const last = stopAt(w, ride.off) ?? w.stops.length - 1;
    const stops = w.stops.slice(0, last + 1);
    return { stops, road: drawn(stops), driven: ride.done ? last : next - 1, at: ride.done ? null : chosen!.place, off: ride.off };
  }, [asking, asking && mine, ride?.on, ride?.next, ride?.off, ride?.done, chosen?.place, own.way, b.routes, b.stops, stop, line?.no, line?.to, comes?.place.lon, comes?.place.lat, comes?.was]);
  useEffect(() => {
    if (!scene) return;
    if (way && manifest && !space) {
      // all that is left of it: towards the horizon the line fades by itself (line.ts). A drive across a country has
      // tens of thousands of points: far ahead a few will do
      const next = (t.there ? [] : drawnWay(way, t.going ? t.along : 0, way.metres)).filter((_, i, all) => i < 1_500 || i % 20 === 0 || i === all.length - 1).map((p) => (([x1, y]) => ({ x: x1, y, tint: p.tint }))(spot(manifest, p)));
      return scene.route(next, next.length - 1);
    }
    if (!track || !manifest || space) return scene.route([], -1);
    if ('comes' in track) { // from where the bus drives now to the stop in one colour, and on from there in the other
      const m = (x: LonLat) => (([x1, y]) => ({ x: x1, y }))(spot(manifest, x)), { points, here, place, was } = track.comes!, all = points.map(m), s1 = onto(all, m(place)).s;
      const left = onFrom(all, Math.max(0, was ? Math.min(s1, onto(all, m(was)).s) : s1 - BEHIND));
      return scene.route(left, left.length - all.length + here);
    }
    const points = (track.road?.points ?? track.stops).map((x) => (([x1, y]) => ({ x: x1, y }))(spot(manifest, x)));
    // the colour changes where the person is, unless that is nowhere near
    const p = track.at && (([x, y]) => ({ x, y }))(spot(manifest, track.at));
    // between which two points of the line: with a road, the nearest two on the way to the next stop
    let from = track.driven;
    if (track.road && from >= 0) {
      const end = track.road.at[from + 1] ?? points.length - 1;
      from = track.road.at[from]!;
      const detour = (i: number) => Math.hypot(p!.x - points[i]!.x, p!.y - points[i]!.y) + Math.hypot(p!.x - points[i + 1]!.x, p!.y - points[i + 1]!.y) - Math.hypot(points[i]!.x - points[i + 1]!.x, points[i]!.y - points[i + 1]!.y);
      if (p) for (let i = from + 1; i < end; i++) if (detour(i) < detour(from)) from = i;
    }
    const [a, z] = [points[from], points[from + 1]];
    const on = p && a && z && Math.hypot(p.x - a.x, p.y - a.y) + Math.hypot(p.x - z.x, p.y - z.y) < 1.4 * Math.hypot(a.x - z.x, a.y - z.y) + 200;
    if (on) points.splice(from + 1, 0, p);
    scene.route(points, from + (on ? 1 : 0));
  }, [scene, manifest, track, space, way, t.going, t.there, t.going && t.along]);

  const making = useDraft(), started = useMaking(), forEvent = !!started?.placing, placing = (forEvent || !!making?.placing) && !help;
  const end1 = pin ?? train ?? (t.goal && !t.goal.person ? t.goal : null) ?? (want?.goal && !want.goal.person ? want.goal : null) ?? halt;
  // the road of each bus on its way here; straight to the stop where it is not known
  const seenAt1 = JSON.stringify(arriving.map((x) => [x.id, x.place]));
  const roads1 = useMemo(() => new Map(manifest && stop ? arriving.map((x) => {
    const l = told?.lines.find((k) => rowOf(k) === x.row), to = l && b.routes && approach(b.routes, b.stops, l, stop.code, x.place);
    return [x.id, (to ? to.points.slice(0, to.here + 1) : [x.place, stop]).map((p) => (([x1, y]) => ({ x: x1, y }))(spot(manifest, p)))] as const;
  }) : []), [seenAt1, manifest, stop, b.routes]);
  const signs = useMemo((): Sign[] => {
    if ((end1 || rides) && manifest && !space) {
      const at1 = (id: string, p: Spot, kind: 'open' | 'place'): Sign => { const [x, y] = spot(manifest, p); return { id, x, y, kind }; };
      return [...new Map((rides ?? []).flatMap((r) => r.train ? [] : [r.stops[0]!, r.stops.at(-1)!]).map((x) => [x.code, at1(x.code, x, 'open')])).values(), ...(end1 ? [at1('end', end1, end1 === halt ? 'open' : 'place')] : [])];
    }
    const party = group?.ends && group.home && manifest && !space && !placing ? [((x, y): Sign => ({ id: 'event', x, y, kind: 'place' }))(...spot(manifest, group.home))] : []; // where the event is
    if ((!riding && !((ride || asking) && track)) || space || !manifest || cc !== b.cc) return party;
    const post = (id: string, at: Spot, kind: 'open' | 'stop'): Sign => { const [x, y] = spot(manifest, at); return { id, x, y, kind }; };
    if ((ride || asking) && track) return track.stops.flatMap((x, i) => (i && i < track.stops.length - 1 && view && view.distance > STOPS_FROM ? [] : [post(x.code, x, x.code === track.off ? 'open' : 'stop')]));
    const shown = looking && view!.distance < STOPS_FROM ? nearest(b.stops, looking, 60, 1.5).map((n) => n.stop).filter((x) => x !== stop) : [];
    const onTheWay = arriving.map((x): Sign => ({ ...post(x.id, x.place, 'stop'), kind: 'bus', road: roads1.get(x.id) ?? [], deck: x.deck, paint: PAINT[cc] ?? PAINT.other!, says: { title: plate(x.no), note: soon(x, ticks) } }));
    return [...shown.map((x) => post(x.code, x, 'stop')), ...(stop ? [{ ...post(stop.code, stop, 'open'), says: onTheWay.length ? undefined : atStop(here1, ticks, only, !b.asks) }] : []), ...onTheWay];
  }, [riding, manifest, cc, b, stop, arriving, roads1, ticks, view, track, space, end1?.lon, end1?.lat, rides, group, placing]);
  // a stop of the map itself was tapped: its times, once the stops with times are here
  const found1 = halt && hasBuses ? stopOf(b, cc, halt) : 'none';
  const code1 = typeof found1 === 'object' ? found1.code : null, there1 = useRef<string | null>(null); // the map is there already
  useEffect(() => { if (code1 && riding) { there1.current = code1; setHalt(null); bus.pick(code1); } }, [code1, riding]);
  // --- the family's photos ---
  const moments = useMoments(group?.id), says1 = useChat(group?.id);
  const shots = useMemo(() => {
    if (!manifest || !group || !view || space || view.distance > SHOTS_FROM || !mayChat(group.role, says1, f.me)) return [];
    const here = moments.all.flatMap((m) => { if (!m.at || (s.prefs.hidePhotos && m.id !== photo1)) return []; const [x, y] = spot(manifest, m.at); return [{ id: m.id, x, y, d: Math.hypot(x - view.x, y - view.y), taken: m.taken, load: () => picture(group.id, m.id, 'small') }]; });
    return here.sort((a, b) => a.d - b.d).slice(0, SHOTS).sort((a, b) => b.taken - a.taken);
  }, [moments, manifest, view, space, group?.id, says1, f.me, s.prefs.hidePhotos, photo1]);
  const quietMap = !!t.goal || placing; // nothing but what it is about
  const stopsToo = !riding && !track && !quietMap;
  useEffect(() => scene?.signs(signs, stopsToo, c), [scene, signs, stopsToo, c]);
  // The lines of the station that is open; all of the city only for who asked for them, as they fill the map. Never under a way or a ride
  const tracks = useMemo(() => (lines && looking && view && (tr.on || spotNow) && !space && !quietMap && !track && view.distance < SEEN_FROM ? inSight(lines, looking, view.distance, spotNow?.marks.map((m) => m.line)) : []), [lines, view, tr.on, platform, space, quietMap, !track]);
  const platforms = useMemo(() => (flat && tr.on && tracks.length && lines && looking ? dots(lines, looking, view!.distance) : []), [tracks]);
  const which = `${tracks.map((x) => x.key).join()} ${platforms.map((x) => x.i).join()}`;
  useEffect(() => { if (scene && manifest) scene.rails(tracks.map((x) => ({ key: x.key, colour: x.colour, points: x.points.map((p) => (([x1, y]) => ({ x: x1, y }))(spot(manifest, p))) })), platforms.map((p) => (([x1, y]) => ({ x: x1, y }))(spot(manifest, p)))); }, [scene, manifest, lines, which]);
  useEffect(() => scene?.shots(quietMap || stop || train || halt ? [] : shots), [scene, shots, quietMap, !stop, !train, !halt]);
  const middleY = () => (inset.top + 76 + size.current.height - covered) / 2; // of what is free
  async function put() {
    const at1 = scene?.at(size.current.width / 2, middleY());
    if (at1 && forEvent) { event1.change({ place: { ...at1, name: (await spotName(at1)).slice(0, 80) }, placing: false }); router.push('/events/new'); } else if (at1) { draft.change({ at: at1, where: 'map', placing: false }); router.push('/moments/new'); }
  }
  // tapped here, or chosen in the search that lies over the map
  const opened = useRef(0), framed = useRef({ of: '', at: 0 });
  useEffect(() => { opened.current = Date.now(); if (stop && manifest && there1.current !== stop.code) fly(stop); there1.current = null; }, [stop?.code, only]);
  // and with it the buses that are near enough for a map one can still read. Not again as they move, nor once a finger moved the map
  useEffect(() => {
    if (!stop || !manifest || !scene || space || !arriving.length || hands.current > opened.current + 400) return;
    const of = `${stop.code} ${only}`;
    if (framed.current.of !== of) framed.current = { of, at: Date.now() }; else if (Date.now() - framed.current.at > 3_000) return; // only the card growing at the start
    let all: ReturnType<typeof whole> | undefined;
    const seen: Spot[] = [stop];
    for (const x of [...arriving].sort((p, q) => km(p.place, stop) - km(q.place, stop))) {
      const to = whole([...seen, x.place], 600);
      if (to.distance > BUSES_FROM) break;
      seen.push(x.place);
      all = to;
    }
    if (all) scene.fly(all);
  }, [scene, stop?.code, only, !arriving.length, covered]);
  useEffect(() => { if (train && manifest && scene) { setPicked(null); setFollow(false); setHiding(false); fly(train); } }, [tr.picked, !train, !!manifest, !!scene]);
  function showBuses(on: boolean) {
    show(null);
    dropStop();
    setBuses(on);
    if (on && mine && manifest && countryAt(mine)?.code === cc) fly(mine);
  }

  // Go to someone: on this map, or on another one that is on the phone
  function show(id: string | null) {
    rails.pick(null);
    if (tapped || halt) dropStop();
    setPicked(id);
    setFollow(false);
    setPlain(false);
    setChoosing(false);
    setHiding(false);
    setPhoto1(undefined);
    const p = people.find((q) => q.id === id);
    if (!p || !group) return;
    family.looked(group.id, p.id);
    if (!p.place || !manifest) return;
    const there = countryAt(p.place)?.code;
    if (space || (there !== cc && there && s.countries[there]?.version)) return void land(there, p.place);
    if (there === cc) fly(p.place);
  }
  function fly(to: Spot) {
    const [x, y] = spot(manifest!, to);
    scene?.fly({ x, y, distance: Math.min(view?.distance ?? 900, 900) });
  }
  // the place of a photo
  const gone1 = useRef<string>(undefined);
  useEffect(() => {
    const [lon1, lat1] = (goal ?? '').split(',').map(Number);
    if (!goal || !manifest || !scene || gone1.current === again || !Number.isFinite(lon1) || !Number.isFinite(lat1)) return;
    gone1.current = again;
    const to = { lon: lon1!, lat: lat1! }, there = countryAt(to)?.code;
    show(null); setFollow(false); setPhoto1(ofPhoto);
    if (space || (there !== cc && there && s.countries[there]?.version)) void land(there, to); else fly(to);
  }, [goal, again, !!manifest, !!scene]);
  useEffect(() => { if (!placing) return; show(null); setSeeking(null); setWant(null); setBuses(false); dropStop(); if (mine && manifest && !space && countryAt(mine)?.code === cc) fly(mine); }, [placing]);
  // chosen on another screen
  useEffect(() => { if (wanted && manifest && scene && people.length) show(wanted); }, [wanted, again, !!manifest, !!scene, !people.length]);
  const looked = useRef<string>(undefined);
  useEffect(() => { if (sought && manifest && canRoute && looked.current !== again) { looked.current = again; seek(); } }, [sought, again, !!manifest, canRoute]); // the place of a plan
  useEffect(() => { setPicked(null); setFollow(false); }, [group?.id]);
  // go to whoever needs help, once: then the map is free to be moved. Again when their first place comes
  const spotted = !!alarm?.person.place;
  useEffect(() => {
    if (!help || !manifest || !scene || alarm.space !== group?.id || helping) return;
    if (t.goal) endTrip();
    cameFrom.current = null;
    setSeeking(null); setWant(null); setBuses(false); dropStop();
    show(alarm.person.id);
  }, [help && alarm.sos.id, spotted, group?.id, !!manifest, !!scene]);
  useEffect(() => { if (follow && at && manifest) fly(at); }, [follow, at?.lon, at?.lat]);
  const back = useRef((): boolean => false);
  back.current = () => {
    if (switching) setSwitching(false); else if (placing) { if (forEvent) { event1.change({ placing: false }); router.push('/events/new'); } else { draft.change({ placing: false }); router.push('/moments/new'); } } else if (choosing) setChoosing(false); else if (seeking) setSeeking(null); else if (want) dropRoads(); else if (film) setPlaying(false); else if (t.goal) endTrip();
    else if (boarding) setBoarding(null); else if (hiding) setHiding(false); else if (train) rails.pick(null); else if (halt || stop) dropStop(); else if (chosen) show(null); else if (buses) showBuses(false); else return false;
    return true;
  };
  useEffect(() => { if (!front || Platform.OS === 'web') return; const sub = BackHandler.addEventListener('hardwareBackPress', () => back.current()); return () => sub.remove(); }, [front]);
  const tapRef = useRef((_x: number, _y: number) => {});
  tapRef.current = (x, y) => {
    if (placing || t.going || t.there || film) return;
    if (space) { // a country on the phone opens, any other place comes to the middle
      if (t.goal || want) return;
      if (seeking) return setSeeking(null);
      const p = scene?.under(x, y);
      const to = p && landAt(p, s.countries, p.finger * 111);
      if (to) void land(to.code, to.at); else if (p) scene?.turnTo(p);
      return;
    }
    const label = nameAt.current?.(x, y), its = label && !label.includes(',') ? people.find((p) => p.id === label)?.id : undefined;
    const id = scene?.hit(x, y);
    const some = !id && group ? scene?.hitShot(x, y) : undefined;
    const code = id || some?.length ? undefined : scene?.hitStop(x, y) ?? (label?.startsWith('station:') ? label : undefined);
    const own1 = code && scene?.fixed(code); // a station or stop of the map itself
    // without a sign, or with all lines shown: a station as near to the finger as it can be meant
    const at1 = !id && !some?.length && !code && !its && lines && view && view.distance < 9_000 && (flat || tracks.length) ? scene?.at(x, y) : null;
    const near1 = at1 ? stationsNear(lines!, at1, 1, Math.max(0.02, (view!.distance * 0.83 * 24) / size.current.height / 1000))[0] : undefined;
    const station1 = own1 && own1.kind === 'station' ? { cc: codeOf(cc), name: own1.name, ...(([lon1, lat1]) => ({ lon: lon1, lat: lat1 }))(unproject(manifest!.origin, own1.x, own1.y)) }
      : near1 ? { cc: tr.cc!, name: near1.name, lon: near1.lon, lat: near1.lat } : null;
    if (t.goal || want) { // another station or stop takes the place of the way that was asked for; nothing else does
      if (!own1) return;
      if (want) void roads.stop();
      setWant(null); setPlaying(false); trip.close(); cameFrom.current = null;
    }
    if (seeking) { setSeeking(null); if (!station1 && !own1) return; }
    if (some?.length) return router.push(`/moments/${some[0]}?space=${group!.id}&of=${some.join()}`);
    if (station1) { dropStop(); rails.pick(station1); return; }
    if (code === 'end') return; // the sign of what is open
    const coming1 = arriving.find((x) => x.id === code);
    if (coming1) return setLineRow(coming1.row);
    if (own1) {
      const [lon1, lat1] = unproject(manifest!.origin, own1.x, own1.y), to = { lon: lon1, lat: lat1, name: called('halt', own1.name) };
      show(null); bus.pick(null);
      setHalt(to);
      if (hasBuses) { setBuses(true); setTapped(!buses || tapped); }
      fly(to);
    } else if (id ?? its) show((id ?? its)!);
    else if (code && riding && b.stops.some((x) => x.code === code)) { rails.pick(null); setPicked(null); setFollow(false); bus.pick(code); }
    else if (picked || hiding) show(null); else if (train) rails.pick(null); else if (halt || stop) dropStop();
  };

  // Rested somewhere new: fetch what is missing there, and note what was looked at. Again once a list of files or a newer map is here
  const listing = Object.values(s.countries).filter((k) => k.plan).length, bare = !!view?.parts.some((p) => p.missing.length);
  useEffect(() => {
    if (!view) return;
    if (edge && !(nearby(looking!)?.code === edge.country.code || km(looking!, edge.at) * 1000 < view.distance)) setEdge(null);
    for (const p of view.parts) void maps.seen(p.cc, p.seen);
    if (stopped && Math.hypot(stopped.x - view.x, stopped.y - view.y) < AWAY) return;
    setStopped(null);
    void (async () => { for (const p of view.parts) if (p.missing.length) await maps.look(p.cc, p.missing); })();
  }, [view, listing, arrived.length]);

  // A mouse has no second finger: the wheel zooms, and the right button (or Shift) moves. Keys as in Zorix:
  // W A S D or the arrows move, Q and E turn, + and - zoom.
  const pressed = useRef(new Set<string>());
  useEffect(() => {
    if (Platform.OS !== 'web' || !scene) return;
    const el = area.current as unknown as HTMLElement;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      scene.pinch(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - size.current.width / 2, e.clientY - size.current.height / 2);
    };
    const slide = (e: PointerEvent) => { if (e.buttons === 2) scene.pan(e.movementX, e.movementY); };
    const menu = (e: Event) => e.preventDefault();
    const drive = () => {
      const on = (...k: string[]) => (k.some((x) => pressed.current.has(x)) ? 1 : 0);
      const d = { right: on('d', 'arrowright') - on('a', 'arrowleft'), ahead: on('w', 'arrowup') - on('s', 'arrowdown'), turn: on('e') - on('q'), zoom: on('+', '=') - on('-', '_') };
      scene.drive(Object.values(d).some(Boolean) ? d : null);
    };
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const k = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey || e.altKey || t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || !KEYS.has(k)) return;
      if (k !== 'shift') e.preventDefault();
      pressed.current.add(k); drive();
    };
    const up = (e: KeyboardEvent) => { pressed.current.delete(e.key.toLowerCase()); drive(); };
    const away = () => { pressed.current.clear(); drive(); };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('pointermove', slide);
    el.addEventListener('contextmenu', menu);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', away);
    return () => {
      away();
      el.removeEventListener('wheel', wheel); el.removeEventListener('pointermove', slide); el.removeEventListener('contextmenu', menu);
      window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', away);
    };
  }, [scene]);

  useEffect(() => scene?.pins(Object.entries(s.countries).flatMap(([code, k]) => (k.places[0] ? [{ ...k.places[0], home: code === s.home }] : []))), [scene, many, s.home]);

  const fade = (toValue: number, duration: number) => new Promise<void>((done) => Animated.timing(veil, { toValue, duration, useNativeDriver: Platform.OS !== 'web' }).start(() => done()));
  async function leave() {
    if (busy.current) return;
    busy.current = true;
    try {
      await fade(1, 260);
      await live.current?.toSpace();
      setSpace(true);
    } catch (e) { console.warn('map: no globe', e); }
    await fade(0, 520);
    busy.current = false;
  }
  function arrive() {
    landing.current = null;
    setSpace(false);
    void fade(0, 520).then(() => { busy.current = false; });
  }
  // Come down in a country that is on this phone. Zooming in lands on the spot itself, the button at its first place.
  async function land(code: string | undefined, at: Spot) {
    const m = code && s.countries[code]?.version ? await maps.manifest(code) : null;
    if (!m || busy.current) return;
    busy.current = true;
    await fade(1, 220);
    landing.current = at;
    if (m === manifest) { live.current?.land(...spot(m, at)); arrive(); } else { setBase(m.country); setManifest(m); }
  }
  const landRef = useRef(() => {});
  landRef.current = () => { const to = landAt(middle.current, s.countries, 400); if (to) void land(to.code, to.at); };

  const [touch] = useState(() => gestures(() => live.current, () => size.current, (x, y) => tapRef.current(x, y), () => void maps.moved(), () => pressed.current.has('shift'), (x, y) => void holdRef.current(x, y)));
  const place = useMemo(() => {
    if (!view || view.distance > 25_000) return undefined;
    let best: { name: string; d: number } | undefined;
    for (const t of towns) {
      const d = Math.hypot(t.at[0] - view.x, t.at[1] - view.y);
      if (!best || d < best.d) best = { name: t.name, d };
    }
    return best && best.d < 30_000 ? best.name : undefined;
  }, [view, towns]);

  const card = { backgroundColor: c.card, borderColor: c.line, borderRadius: radius.md };
  const home = country?.places[0];
  const lessShown = !!(s.prefs.hideFamily || s.prefs.hidePhotos);
  // `keep`: what stays longest when the card needs the room (arrange.ts). `more`: only behind "More buttons", which goes too where they would not fit
  const listed = buses && !tapped; // the button asked for them
  const fit: { keep: number; more?: boolean; label: string; on?: boolean; path: string; onPress: () => void }[] = failed || !manifest || t.going || film ? [] : fitting([
    ...(canRoute && !t.goal && !want && !seeking && !placing ? [{ keep: 5, label: 'Find a place', path: 'M11 4a7 7 0 100 14 7 7 0 000-14M16 16l4.5 4.5', onPress: seek }] : []),
    ...(!space && !placing && !t.goal && !want ? [{ keep: 6, label: lines ? (listed ? 'Hide trains and buses' : 'Trains and buses') : listed ? 'Hide buses' : 'Buses', on: listed, path: BUS_PATH, onPress: () => showBuses(!listed) }] : []),
    ...(!space && !placing && !t.goal && !want && !seeking && group ? [{ keep: lessShown ? 5 : 3, more: !lessShown, label: `Show on my map${lessShown ? ', something is hidden' : ''}`, on: lessShown, path: lessShown ? P.hidden : P.eye, onPress: () => { const open = !hiding; show(null); showBuses(false); setHiding(open); } }] : []),
    { keep: 4, more: true, label: 'Zoom in', path: 'M12 5v14M5 12h14', onPress: () => scene?.zoom(1.8) },
    { keep: 4, more: true, label: 'Zoom out', path: 'M5 12h14', onPress: () => scene?.zoom(1 / 1.8) },
    ...(flat ? [] : [{ keep: 2, more: true, label: 'Face north', path: 'M12 4l5 15-5-3.5L7 19z', onPress: () => scene?.north() }]),
    { keep: 1, more: true, label: `Go to ${home?.name}`, path: 'M4 11.5L12 5l8 6.5M6.5 10v9h11v-9', onPress: () => { if (home && space) scene?.turnTo(home); else if (home) { const [x, y] = spot(manifest, home); scene?.fly({ x, y, distance: 900 }); } } },
    { keep: 4, label: more ? 'Fewer buttons' : 'More buttons', on: more, path: more ? 'M7 10l5 5 5-5' : 'M5 11.3a.7.7 0 100 1.4.7.7 0 000-1.4M12 11.3a.7.7 0 100 1.4.7.7 0 000-1.4M19 11.3a.7.7 0 100 1.4.7.7 0 000-1.4', onPress: () => setMore(!more) },
  ], covered, sosHere, size.current.height - inset.top - 76);
  const tools = fit.filter((x) => !x.more || more);

  const freeArea = () => ({ width: size.current.width, top: inset.top + 80, bottom: size.current.height - covered, tools: column(tools.length, sosHere) }); // for names
  // what is written beside a beacon, or a bus
  const naming = (ids: string[]) => {
    const [kind] = ids[0]!.split(':');
    if (kind === 'station') { const s2 = scene?.fixed(ids[0]!); return s2 ? { title: s2.name, note: '', codes: s2.codes } : null; } // only those that the map cannot write itself (map/tags.ts)
    const sign = signs.find((x) => x.id === ids[0]);
    if (sign?.says) return { ...sign.says, first: true };
    if (`${kind}:` === SHOT) return ids.length > 1 ? { title: `${ids.length} photos`, note: '' } : null;
    const who = ids.flatMap((id) => people.filter((p) => p.id === id));
    if (!who.length || ids.includes(picked ?? '')) return null;
    const notes = [...new Set(who.map((p) => says(p.id)))];
    return { title: list(who.map((p) => (p.id === f.me ? 'You' : nameOf(p)))), note: notes.length === 1 ? notes[0]! : `${who.length} people` };
  };
  // someone picked who is not in view: which way, and how far
  const seenAt = placed?.find((g) => g.ids.includes(picked ?? ''));
  const inView = !!seenAt && seenAt.x > 0 && seenAt.x < size.current.width && seenAt.y > inset.top + 72 && seenAt.y < size.current.height - covered;
  const centre = view && manifest ? (([lon, lat]) => ({ lon, lat }))(unproject(manifest.origin, view.x, view.y)) : null;
  const place2 = at && countryAt(at);
  const elsewhere = chosen && place2 && place2.code !== cc && !s.countries[place2.code]?.version ? place2 : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }} onLayout={(e) => { if (!e.nativeEvent.layout.width) return; /* behind another tab */ size.current = e.nativeEvent.layout; setLaid(true); requestAnimationFrame(() => live.current?.resize()); }}>
      <StatusBar style={failed || !manifest ? 'auto' : space || dark ? 'light' : 'dark'} />
      {flat ? begun && <View style={StyleSheet.absoluteFill} accessible={false} onTouchStart={() => { hands.current = Date.now(); }}><FlatMap hears={hears} onStart={hears.onStart} naming={naming} area={freeArea} quiet={quietMap} /></View>
        : <Canvas key={life} ref={canvas} style={StyleSheet.absoluteFill} />}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: veil, backgroundColor: '#0B1220' }]} />
      {!flat && <View ref={area} style={[StyleSheet.absoluteFill, Platform.OS === 'web' && ({ touchAction: 'none', cursor: 'grab' } as object)]} {...touch.panHandlers} onTouchStart={() => { hands.current = Date.now(); }} onTouchEnd={() => { hands.current = Date.now(); }}
        accessible accessibilityLabel={`3D map of ${place ?? country?.name}. One finger looks around, two fingers move and zoom. There are buttons to zoom and to face north.`} />}

      {!flat && !space && !quietMap && <Names again={() => scene?.redraw()} moved={moved} under={nameAt} naming={naming} area={freeArea} />}

      {placing && !space && !!covered && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: middleY() - 88, alignItems: 'center' }}>
          <View style={{ position: 'absolute', top: 71, width: 14, height: 14, backgroundColor: '#FFFFFF', transform: [{ rotate: '45deg' }] }} />
          <View style={{ width: 80, height: 80, borderRadius: 20, backgroundColor: '#FFFFFF', padding: 4, boxShadow: '0 6px 18px rgba(10,14,28,0.35)' }}>{forEvent ? <Mark space={{ id: '', name: '', ends: 1 }} size={72} /> : <Image source={{ uri: files.find(making!.id, 'small') ?? undefined }} style={{ width: 72, height: 72, borderRadius: 16 }} />}</View>
        </View>
      )}

      <View pointerEvents="box-none" style={[s1.top, { paddingTop: inset.top + 12 }]}>
        {help && !t.going && <SosTop alarm={alarm} />}
        {t.going ? <NextTurn now={now} /> : (!help || t.goal || want) && <View style={[s1.bar, card]}>
          {seeking || want || t.goal || placing ? (
            <>
              <Icon label="Back" path="M15 5l-7 7 7 7" onPress={() => back.current()} />
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text accessibilityRole="header" numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 17 }}>{placing ? (forEvent ? 'Where is it?' : 'Where was it?') : seeking ? 'Find a place' : want ? 'Directions' : t.there ? t.goal!.name : `To ${t.goal!.name}`}</Text>
                <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{placing ? 'Move the map' : seeking ? seeking.name : want ? want.area.name : t.there ? 'You are there' : wayNote(t, t.goal!.person ? chosen : undefined, now)}</Text>
              </View>
              {!!t.goal && !t.there && !t.goal.person && t.goal.name !== 'Home' && <Save place={t.goal} />}
            </>
          ) : (
            <>
              <Pressable accessibilityRole="button" accessibilityLabel={space ? 'Earth' : `${group?.name ?? 'Zia'}. Change space`} disabled={space || !group} onPress={() => setSwitching(true)} style={({ pressed }) => ({ flex: 1, minHeight: 58, justifyContent: 'center', paddingLeft: 12, opacity: pressed ? 0.6 : 1 })}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Text accessibilityRole="header" numberOfLines={1} style={{ color: c.ink, fontFamily: fonts.bold, fontSize: 17, flexShrink: 1 }}>{space ? 'Earth' : group?.name ?? place ?? country?.name}</Text>
                  {!space && !!group && <Svg width={18} height={18} viewBox="0 0 24 24"><Path d="M6 9l6 6 6-6" stroke={c.mute} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>}
                  {news && !space && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} />}
                </View>
                <Text numberOfLines={1} style={{ color: c.mute, fontFamily: fonts.regular, fontSize: 13 }}>{[TRIAL && `Test ${BUILD ?? ''}${manifest ? `, map of ${made(manifest.version)}` : ''}`, space ? 'As it is right now' : cc === s.home || !group ? seenHow(people.find((p) => p.id === f.me), now, !!group?.ends) || country?.name : [place, country?.name].filter(Boolean).join(', '), fps].filter(Boolean).join(', ')}</Text>
              </Pressable>
              {many > 1 && (space || flat || choosing) && <TextButton title={choosing ? 'Close' : 'Maps'} onPress={() => setChoosing(!choosing)} />}
              <Pressable accessibilityRole="button" accessibilityLabel="Your account" onPress={() => router.push('/account')} hitSlop={4} style={({ pressed }) => ({ padding: 8, opacity: pressed ? 0.6 : 1 })}>
                <Face id={avatarOf(people.find((p) => p.id === f.me) ?? { id: f.me ?? '', avatar: null })} size={42} />
              </Pressable>
            </>
          )}
        </View>}
        {choosing && Object.entries(s.countries).map(([code, k]) => (
          <View key={code} style={s1.wide}>
            <Row title={full({ code, name: k.name })} note={code === s.home ? 'Home' : k.places[0]?.name} end={code === cc ? <Text style={{ color: c.accentText, fontFamily: fonts.bold, fontSize: 13 }}>Open</Text> : undefined}
              onPress={() => { setChoosing(false); if (space) void land(code, k.places[0]!); else if (code !== cc) void land(code, k.places[0]!); }} />
          </View>
        ))}
        {!flat && !s.moved && !t.goal && !seeking && !want && !!manifest && !failed && !space && Platform.OS !== 'web' && (
          <View pointerEvents="none" style={[s1.away, card, { paddingLeft: 14, minHeight: 36 }]}>
            <Text style={{ color: c.ink, fontFamily: fonts.medium, fontSize: 13 }}>One finger looks around, two fingers move</Text>
          </View>
        )}
        {!!at && !t.goal && !help && !!centre && !inView && !space && !!placed && (
          <View style={[s1.away, card]}>
            <Face id={avatarOf(chosen!)} size={32} />
            <Text style={{ color: c.ink, fontFamily: fonts.medium, fontSize: 13 }}><Text style={{ fontFamily: fonts.bold }}>{nameOf(chosen!)}</Text>, {far(centre, at)} away</Text>
            <View style={{ transform: [{ rotate: `${bearing(centre, at) + (scene?.turned() ?? 0)}deg` }] }}>
              <Svg width={18} height={18} viewBox="0 0 24 24"><Path d="M12 19V5M6 11l6-6 6 6" stroke={c.ink} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
            </View>
          </View>
        )}
      </View>

      <View pointerEvents="box-none" style={[s1.bottom, { paddingBottom: below }]}>
        <View pointerEvents="box-none" style={{ gap: GAP, zIndex: 5 }}>
          {!!tools.length && <View style={[s1.tools, card]}>{tools.map(({ keep: _, more: _m, ...b }) => <Icon key={b.path} {...b} />)}</View>}
          <SosButton />
        </View>
        <View pointerEvents="box-none" onLayout={(e) => setSheet(e.nativeEvent.layout.height)} style={{ gap: 10 }}>
        {alarm && !t.goal && !want && !seeking ? <SosSheet key={alarm.sos.id} alarm={alarm} people={f.people[alarm.space] ?? []} me={f.me} from={f.here ?? people.find((p) => p.id === f.me)?.place ?? null}
              guardian={['owner', 'guardian'].includes(f.spaces.find((x) => x.id === alarm.space)?.role ?? '')} onWay={ways ? () => goTo({ lon: alarm.person.place!.lon, lat: alarm.person.place!.lat, name: nameOf(alarm.person), person: alarm.person.id }) : null} onClose={() => show(null)} />
          : placing ? <PlaceSheet ready={!space && !!manifest} here={mine && manifest && !space && !failed ? () => fly(mine) : null} onPut={put} />
          : failed ? <Sheet title={flat ? 'No map' : 'No 3D map'} note={failed} end={!flat && hasFlat(Object.keys(s.countries)) ? <TextButton title="Use 2D" label="Change to the 2D map" onPress={() => router.push('/maps/look')} /> : undefined} />
          : !manifest ? <Opening name={country?.name} />
          : space && !seeking && !want && !t.goal ? <Below country={under} onOpen={(code) => void land(code, s.countries[code]!.places[0]!)} />
          : seeking ? <FindPlace key={again} start={sought} area={seeking} from={f.here ?? people.find((p) => p.id === f.me)?.place ?? null} home={group?.home ? { ...group.home, name: group.ends ? group.place ?? group.name : 'Home', of: group.name } : undefined} people={people.filter((p) => p.id !== f.me)} now={now}
              room={size.current.height - inset.top - Math.max(below, typing) - 290} onGo={goTo} onClose={() => setSeeking(null)} />
          : want ? <GetRoads area={want.area} onClose={dropRoads} />
          : t.there ? <There person={chosen} home={!!group?.home && !group.ends && t.goal?.name !== 'Home'} onHome={() => goTo({ ...group!.home!, name: 'Home' })} onClose={endTrip} />
          : t.going ? <OnTheWay person={chosen} now={now} room={size.current.height * 0.25} onEnd={endTrip} />
          : film && manifest && !space ? <PlayWay me={f.me ?? ''} scene={scene} spot={(p) => spot(manifest, p)} look={(p, least) => scene?.fly(whole(p, least))} covered={covered} hands={() => hands.current} onClose={() => setPlaying(false)} />
          : t.goal ? <ChooseWay now={now} room={size.current.height * 0.25} tells={seen1 ? tells : undefined} onTell={() => setTells(!tells)} onPlay={manifest && !space ? () => setPlaying(true) : undefined} onClose={endTrip} />
          : edge && !chosen && !stop && !s.countries[edge.country.code]?.version ? <Edge country={edge.country} at={edge.at} onClose={() => setEdge(null)} />
          : chosen && group && ride && !elsewhere && !plain ? <RideCard space={group} person={chosen} ride={ride} me={chosen.id === f.me} now={now}
              follow={follow} onFollow={() => setFollow(!follow)} onPlain={() => setPlain(true)} onClose={() => show(null)} />
          : chosen && group && chosen.id === f.me ? <PauseSheet space={group} me={chosen} people={people} now={now} onClose={() => show(null)} />
          : elsewhere ? <FarAway person={chosen!} country={elsewhere} now={now} onClose={() => show(null)} />
          : chosen && group ? <PersonCard space={group} person={chosen} says={says(chosen.id)} from={f.here ?? people.find((p) => p.id === f.me)?.place ?? null} now={now}
              guardian={!group.ends && (group.role === 'owner' || group.role === 'guardian')} follow={follow} onFollow={() => setFollow(!follow)} onWay={() => goTo({ lon: chosen.place!.lon, lat: chosen.place!.lat, name: nameOf(chosen), person: chosen.id })} onClose={() => show(null)} />
          : hiding && group ? <OnMyMap event={!!group.ends} onChange={() => setPhoto1(undefined)} onClose={() => setHiding(false)} />
          : spotNow ? <StationSheet i={spotNow.i} flat={flat} here={byMe || (mine && km(mine, spotNow) < 3) ? mine : null} room={size.current.height * 0.3} onWay={areaHere(spotNow) ? () => goTo({ lon: spotNow.lon, lat: spotNow.lat, name: called('station', spotNow.name) }) : undefined} onClose={() => rails.pick(null)} />
          : train || halt ? <PostSheet key={(train ?? halt)!.name} name={train ? called('station', train.name) : halt!.name} note={train ? (tr.rails || tr.none || tr.failed ? 'No times for this station yet' : 'Getting the times.') : found1 === 'waits' || code1 ? 'Getting the times.' : found1 === 'failed' ? 'Can’t get the times right now.' : 'No bus times here yet'}
              onWay={areaHere((train ?? halt)!) ? () => goTo({ lon: (train ?? halt)!.lon, lat: (train ?? halt)!.lat, name: train ? called('station', train.name) : halt!.name }) : undefined} onClose={() => back.current()} />
          : stop && boarding ? <BoardSheet line={boarding} stop={stop} spaces={f.spaces} people={f.people} me={f.me} room={size.current.height * 0.4}
              onClose={() => setBoarding(null)} onBoard={() => { setBoarding(null); bus.pick(null); show(f.me); }} />
          : stop ? <StopSheet stop={stop} now={ticks} room={size.current.height * 0.3} line={line} onLine={(l) => setLineRow(only === rowOf(l) ? null : rowOf(l))} onBoard={own.ride || !f.me ? undefined : setBoarding} onWay={areaHere(stop) ? () => goTo({ lon: stop.lon, lat: stop.lat, name: stop.name }) : undefined} onClose={dropStop} />
          : asking ? <BoardSheet line={{ no: asking.way.no, to: asking.way.stops.at(-1)!.code }} stop={asking.way.stops[0]!} found={asking} spaces={f.spaces} people={f.people} me={f.me} room={size.current.height * 0.4}
              onClose={noticing.no} onBoard={() => show(f.me)} />
          : buses && !training && (!hasBuses || b.nobody || b.off) ? <NoBuses off={hasBuses && !b.nobody ? b.off : null} onClose={() => showBuses(false)} />
          : riding || training ? <NearSheet around={around} here={byMe} buses={riding && !b.nobody && !b.off} room={size.current.height * 0.3} onPick={(x) => bus.pick(x.code)} onStation={(x) => rails.pick({ cc: tr.cc!, name: x.name, lon: x.lon, lat: x.lat })} onClose={() => showBuses(false)} />
          : myself && f.allowed && shut.allowed === false && shut.on.includes(group!.id) ? <OnlyWhileOpen space={group!} me={myself} />
          : askAlarm.on ? <AlarmAsk onDone={askAlarm.done} />
          : updates(s)?.ask ? <Update />
          : arrived.length && kept !== arrived.join() ? <NewMap names={arrived.map((x) => s.countries[x]!.name)} onLater={() => setKept(arrived.join())} />
          : isSlow(s.prefs.look, s.fit) ? <SlowMap />
          : <>
              {empty && <Sheet title="The map didn’t open" note="Your family still shows where they are." end={<TextButton title="Try again" onPress={restart} />} />}
              <Arriving bare={bare} place={place ?? country?.name ?? ''} onStop={() => { if (view) setStopped({ x: view.x, y: view.y }); void maps.stopLooking(); }} />
              <ShareLine card />
              {!!group && <HomeCard space={group} people={people} me={f.me} now={now} says={says} onPick={show} />}
            </>}
        <Text style={[s1.credit, { fontFamily: fonts.medium }]}>{space ? 'Earth pictures: NASA' : view?.parts.some((p) => p.cc === 'SG') ? '© OpenStreetMap contributors, LTA, URA, HDB' : '© OpenStreetMap contributors'}</Text>
        </View>
      </View>
      {switching && <SpacesSheet onClose={() => setSwitching(false)} />}
    </View>
  );
}

function Icon({ label, path, onPress, on }: { label: string; path: string; onPress: () => void; on?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={on === undefined ? undefined : { selected: on }} onPress={onPress}
      style={({ pressed }) => ({ borderRadius: 16, backgroundColor: on ? c.accent : 'transparent', width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
      <Svg width={24} height={24} viewBox="0 0 24 24"><Path d={path} stroke={on ? c.accentInk : c.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
    </Pressable>
  );
}

const s1 = StyleSheet.create({
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16, gap: 8 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 60, paddingHorizontal: 6, borderWidth: 1, maxWidth: 480, width: '100%', alignSelf: 'center' },
  wide: { maxWidth: 480, width: '100%', alignSelf: 'center' },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 16, gap: 10 },
  away: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'center', borderWidth: 1, borderRadius: 24, paddingVertical: 5, paddingLeft: 6, paddingRight: 14 },
  tools: { borderWidth: 1, alignSelf: 'flex-end', padding: 2 },
  // on the map itself, so it needs its own ground to be read on
  credit: { alignSelf: 'flex-start', fontSize: 11, color: '#FFFFFF', backgroundColor: 'rgba(12,13,22,0.55)', borderRadius: 8, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3 },
});
