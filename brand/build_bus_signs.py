"""The bus signs on the 3D map: a stop, the open stop, a bus on its way. Run: python3 brand/build_bus_signs.py
Their order and measures are those in apps/mobile/src/map/signs.ts."""
import subprocess, tempfile
from pathlib import Path
from PIL import Image

CELL = 128
TEAL, WHITE = '#0E8F79', '#FFFFFF'
BUS = '<path d="M7 4h10a3 3 0 013 3v7a3 3 0 01-3 3H7a3 3 0 01-3-3V7a3 3 0 013-3zM4 11h16M8 17v2.5M16 17v2.5M8 14.200h.01M16 14.200h.01"/>'

def sign(ground, ink, edge, round_):
    return f'''<svg width="{CELL}" height="{CELL}" viewBox="0 0 64 64"><rect x="7" y="9" width="50" height="50" rx="{round_}" fill="#0C0D16" opacity=".28"/>
      <rect x="7" y="6" width="50" height="50" rx="{round_}" fill="{ground}" stroke="{edge}" stroke-width="3"/>
      <g transform="translate(15 14) scale(1.417)" fill="none" stroke="{ink}" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round">{BUS}</g></svg>'''

with tempfile.TemporaryDirectory() as tmp:
    page, shot = Path(tmp, 'signs.html'), Path(tmp, 'signs.png')
    page.write_text('<body style="margin:0;display:flex">' + sign(WHITE, TEAL, WHITE, 16) + sign(TEAL, WHITE, WHITE, 16) + sign(TEAL, WHITE, WHITE, 25))
    subprocess.run(['node', '-e', '''const { chromium } = require('playwright'); const [page, shot, width, height] = process.argv.slice(1);
      chromium.launch().then(async (b) => { const p = await b.newPage({ viewport: { width: +width, height: +height } }); await p.goto('file://' + page);
      await p.screenshot({ path: shot, omitBackground: true }); await b.close(); })''', str(page), str(shot), str(CELL * 3), str(CELL)], check=True)
    Image.open(shot).save('apps/mobile/assets/map/signs.webp', quality=92)
