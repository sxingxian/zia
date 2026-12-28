"""The signs on the 3D map: a bus stop, the open stop, a bus on its way, the place a way ends at, a station. Run: python3 brand/build_bus_signs.py
Their order and measures are those in apps/mobile/src/map/signs.ts."""
import subprocess, tempfile
from pathlib import Path
from PIL import Image

CELL = 128
TEAL, WHITE, INK = '#0E8F79', '#FFFFFF', '#15161D'
BUS = '<path d="M7 4h10a3 3 0 013 3v7a3 3 0 01-3 3H7a3 3 0 01-3-3V7a3 3 0 013-3zM4 11h16M8 17v2.5M16 17v2.5M8 14.200h.01M16 14.200h.01"/>'
TRAIN = '<path d="M9 3.500h6a4 4 0 014 4v6.500a3 3 0 01-3 3H8a3 3 0 01-3-3V7.500a4 4 0 014-4zM5 10.500h14M9.500 17l-2 3.500M14.500 17l2 3.500M8.800 13.800h.01M15.200 13.800h.01"/>'
PIN = '<path d="M12 20s6-5.400 6-10A6 6 0 006 10c0 4.600 6 10 6 10zM12 8.200a2 2 0 100 4 2 2 0 000-4"/>'

def sign(ground, ink, edge, round_, drawn=BUS):
    return f'''<svg width="{CELL}" height="{CELL}" viewBox="0 0 64 64"><rect x="7" y="9" width="50" height="50" rx="{round_}" fill="#0C0D16" opacity=".28"/>
      <rect x="7" y="6" width="50" height="50" rx="{round_}" fill="{ground}" stroke="{edge}" stroke-width="3"/>
      <g transform="translate(15 14) scale(1.417)" fill="none" stroke="{ink}" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round">{drawn}</g></svg>'''

with tempfile.TemporaryDirectory() as tmp:
    page, shot = Path(tmp, 'signs.html'), Path(tmp, 'signs.png')
    page.write_text('<body style="margin:0;display:flex">' + sign(WHITE, TEAL, WHITE, 16) + sign(TEAL, WHITE, WHITE, 16) + sign(TEAL, WHITE, WHITE, 25) + sign(TEAL, WHITE, WHITE, 25, PIN) + sign(INK, WHITE, WHITE, 16, TRAIN))
    subprocess.run(['node', '-e', '''const { chromium } = require('playwright'); const [page, shot, width, height] = process.argv.slice(1);
      chromium.launch().then(async (b) => { const p = await b.newPage({ viewport: { width: +width, height: +height } }); await p.goto('file://' + page);
      await p.screenshot({ path: shot, omitBackground: true }); await b.close(); })''', str(page), str(shot), str(CELL * 5), str(CELL)], check=True)
    sheet = Image.open(shot)
    sheet.save('apps/mobile/assets/map/signs.webp', quality=92)
    for i, name in enumerate(('stop', 'open', 'bus', 'place')):  # one by one for the 2D map, which names its stations itself
        sheet.crop((i * CELL, 0, (i + 1) * CELL, CELL)).save(f'apps/mobile/assets/map/sign-{name}.webp', quality=92)
