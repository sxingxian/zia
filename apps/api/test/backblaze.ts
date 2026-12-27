// A pretend Backblaze: a bucket that keeps every version until it is deleted by its number
export type Cloud = Map<string, { version: string; data: Uint8Array }[]>;
let n = 0;
export async function backblaze(req: Request, cloud: Cloud) {
  const url = new URL(req.url), name = url.pathname.split('/').slice(2).join('/');
  if (url.host === 'api.backblazeb2.com') {
    if (req.headers.get('authorization') !== `Basic ${btoa('id:key')}`) return new Response('{}', { status: 401 });
    return Response.json({ apiInfo: { storageApi: { s3ApiUrl: 'https://s3.eu-central-003.backblazeb2.com', allowed: { buckets: [{ id: 'b', name: 'zia' }], capabilities: ['listFiles', 'readFiles', 'writeFiles', 'deleteFiles'] } } } });
  }
  if (!/^AWS4-HMAC-SHA256 Credential=id\/\d{8}\/eu-central-003\/s3\/aws4_request/.test(req.headers.get('authorization') ?? '') || !url.pathname.startsWith('/zia')) return new Response('<Code>AccessDenied</Code>', { status: 403 });
  if (req.method === 'PUT') { cloud.set(name, [...(cloud.get(name) ?? []), { version: `v${++n}`, data: new Uint8Array(await req.arrayBuffer()) }]); return new Response(null); }
  if (url.searchParams.has('versions') && !url.searchParams.has('prefix')) { // all of it, two at a time
    const all = [...cloud].flatMap(([k, v]) => v.map((x) => ({ k, ...x }))), from = url.searchParams.has('key-marker') ? all.findIndex((x) => x.k === url.searchParams.get('key-marker') && x.version === url.searchParams.get('version-id-marker')) + 1 : 0, part = all.slice(from, from + 2), more = from + 2 < all.length;
    return new Response(`<ListVersionsResult><IsTruncated>${more}</IsTruncated>${part.map((x) => `<Version><Key>${x.k}</Key><VersionId>${x.version}</VersionId><Size>${x.data.length}</Size></Version>`).join('')}${more ? `<NextKeyMarker>${part[1]!.k}</NextKeyMarker><NextVersionIdMarker>${part[1]!.version}</NextVersionIdMarker>` : ''}</ListVersionsResult>`);
  }
  if (url.searchParams.has('versions')) return new Response(`<ListVersionsResult>${[...cloud].filter(([k]) => k.startsWith(url.searchParams.get('prefix')!)).flatMap(([k, all]) => all.map((x) => `<Version><Key>${k}</Key><VersionId>${x.version}</VersionId></Version>`)).join('')}</ListVersionsResult>`);
  if (req.method === 'POST') {
    for (const [, k, v] of (await req.text()).matchAll(/<Key>([^<]+)<\/Key><VersionId>([^<]+)</g)) { const left = cloud.get(k!)!.filter((x) => x.version !== v); if (left.length) cloud.set(k!, left); else cloud.delete(k!); }
    return new Response('<DeleteResult></DeleteResult>');
  }
  const last = cloud.get(name)?.at(-1);
  return last ? new Response(last.data as Uint8Array<ArrayBuffer>) : new Response('<Code>NoSuchKey</Code>', { status: 404 });
}
