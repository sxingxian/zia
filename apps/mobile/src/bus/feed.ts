// Live bus positions as transport services publish them: GTFS Realtime, in protobuf. Reads only what Zia uses and
// skips the rest. Pure, tested in Node. https://gtfs.org/documentation/realtime/proto/
export type Vehicle = {
  id: string; trip: string; route: string; lon: number; lat: number; at: number; // at: ms, 0 if not said
  start?: number; // minutes after midnight when this run began, for trips that go every so many minutes
  bearing?: number; // degrees; 0 is left out, as many buses send that when they don't know
};

type Field = { no: number; value: number; bytes?: Uint8Array };
const text = new TextDecoder();

function fields(b: Uint8Array): Field[] {
  const out: Field[] = [];
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 0;
  const varint = () => {
    let v = 0;
    for (let k = 1; ; k *= 128) {
      if (i >= b.length || k > 2 ** 63) throw new Error('This is not a bus feed.');
      const x = b[i++]!;
      v += (x & 127) * k; // no bit operations: times pass 32 bits
      if (x < 128) return v;
    }
  };
  while (i < b.length) {
    const tag = varint();
    const [no, wire] = [Math.floor(tag / 8), tag % 8];
    if (wire === 0) out.push({ no, value: varint() });
    else if (wire === 1 || wire === 5) {
      const n = wire === 1 ? 8 : 4;
      if (i + n > b.length) throw new Error('This is not a bus feed.');
      out.push({ no, value: wire === 5 ? view.getFloat32(i, true) : 0 });
      i += n;
    } else if (wire === 2) {
      const n = varint();
      if (i + n > b.length) throw new Error('This is not a bus feed.');
      out.push({ no, value: 0, bytes: b.subarray(i, i + n) });
      i += n;
    } else throw new Error('This is not a bus feed.');
  }
  return out;
}
const part = (f: Field[], no: number) => fields(f.find((x) => x.no === no)?.bytes ?? new Uint8Array());
const say = (f: Field[], no: number) => text.decode(f.find((x) => x.no === no)?.bytes ?? new Uint8Array());
const num = (f: Field[], no: number) => f.find((x) => x.no === no)?.value ?? 0;

export function vehicles(feed: Uint8Array): Vehicle[] {
  const top = fields(feed);
  const made = num(part(top, 1), 3);
  return top.flatMap((e) => {
    if (e.no !== 2 || !e.bytes) return [];
    const entity = fields(e.bytes);
    const v = part(entity, 4);
    if (num(entity, 2) || !v.length) return []; // deleted, or news about something else
    const [trip, where, which] = [part(v, 1), part(v, 2), part(v, 8)];
    const [lat, lon] = [num(where, 1), num(where, 2)];
    if (!lat || !lon || Math.abs(lat) > 85 || Math.abs(lon) > 180) return []; // no position
    const began = /^(\d{1,2}):(\d\d):\d\d$/.exec(say(trip, 2));
    const bearing = num(where, 3);
    return [{
      id: say(which, 1) || say(entity, 1), trip: say(trip, 1), route: say(trip, 5), lon, lat, at: (num(v, 5) || made) * 1000,
      ...(began && { start: Number(began[1]) * 60 + Number(began[2]) }), ...(bearing > 0 && bearing < 360 && { bearing }),
    }];
  });
}
