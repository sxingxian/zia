"""Builds the profile pictures and the map marker for the app from brand/avatars/ and brand/renders/map-beacon-cut.png
(the beacon of map-beacon.png without its shadow).

  apps/mobile/src/family/avatars.json      every picture as SVG, for the screens
  apps/mobile/assets/map/avatars.webp      the same pictures in one sheet, 10 a row, for the 3D map
  apps/mobile/assets/map/beacon.webp       the glass beacon, teal and grey (an old place) side by side
Run from the repo root: python3 brand/build_avatars.py   (needs Pillow, and Playwright for Node; dev-only)
"""
import json, re, subprocess, sys, tempfile
from pathlib import Path
from PIL import Image
sys.path.insert(0, 'brand/avatars')
import library

OUT = Path('apps/mobile/assets/map')
CELL, COLS = 128, 10
pals, hobbies = library.library()
every = [(f'{kind}:{name.lower()}', name, svg) for kind, group in (('pal', pals), ('hobby', hobbies)) for name, svg in group.items()]

with tempfile.TemporaryDirectory() as tmp:
    page, shot = Path(tmp, 'sheet.html'), Path(tmp, 'sheet.png')
    page.write_text(f'<body style="margin:0;display:grid;grid-template-columns:repeat({COLS},{CELL}px);grid-auto-rows:{CELL}px">' + ''.join(s for *_, s in every))
    subprocess.run(['node', '-e', '''const { chromium } = require('playwright'); const [page, shot, width, height] = process.argv.slice(1);
      chromium.launch().then(async (b) => { const p = await b.newPage({ viewport: { width: +width, height: +height } }); await p.goto('file://' + page);
      await p.screenshot({ path: shot, omitBackground: true }); await b.close(); })''', str(page), str(shot), str(CELL * COLS), str(CELL * -(-len(every) // COLS))], check=True)
    Image.open(shot).save(OUT / 'avatars.webp', quality=88)

# The soft shadow under the hobby pictures is a filter that phones draw slowly; the screens do without
def for_screens(svg):
    svg = re.sub(r'<defs><filter.*?</filter></defs>', '', svg)
    return re.sub(r' filter="[^"]*"| role="[^"]*"| aria-label="[^"]*"', '', svg)
Path('apps/mobile/src/family').mkdir(exist_ok=True)
Path('apps/mobile/src/family/avatars.json').write_text(json.dumps([{'id': i, 'name': n, 'svg': for_screens(s)} for i, n, s in every], separators=(',', ':')))

# Where the tip and the middle of the beacon are: BEACON in apps/mobile/src/map/people.ts
teal = Image.open('brand/renders/map-beacon-cut.png').convert('RGBA').crop((95, 30, 439, 462)).resize((256, 322), Image.LANCZOS)
grey = teal.convert('LA').convert('RGBA')
both = Image.new('RGBA', (512, 322))
both.paste(teal, (0, 0)); both.paste(Image.blend(teal, grey, 0.88), (256, 0))
both.save(OUT / 'beacon.webp', quality=90)
