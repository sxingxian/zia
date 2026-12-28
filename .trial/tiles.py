import json, urllib.request, zipfile, io, sys
rel = 'https://github.com/sxingxian/zia-maps/releases/download/' + sys.argv[1] + '/'
get = lambda f: urllib.request.urlopen(rel + f).read()
m = json.loads(get(sys.argv[2])); packs = {}
with zipfile.ZipFile(sys.argv[3], 'w') as out:
    for a in m['flat']['archives']:
        p = packs.setdefault(a['pack'], None) or get(a['pack']); packs[a['pack']] = p
        z = zipfile.ZipFile(io.BytesIO(p[a['offset']:a['offset'] + a['bytes']]))
        for n in z.namelist():
            if n.endswith('.pbf'): out.writestr('SG-' + n, z.read(n))
