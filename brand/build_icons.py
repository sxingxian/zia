"""Builds every Zia icon from the Blender renders in brand/renders/.

The glass beacon is rendered in Blender (brand/blender/beacon.py, backdrops from brand/blender/backdrop.py):
  zia-mark.png        1024, transparent: the beacon alone (app logo, landing page, splash)
  zia-icon-light.png  1024, beacon in front of white frosted glass (phone icon)
  zia-icon-dark.png   1024, beacon in front of night frosted glass (phone icon, dark mode)
Run from the repo root: python3 brand/build_icons.py   (needs Pillow; dev-only)
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps

R = Path('brand/renders')
MOBILE, LANDING = Path('apps/mobile/assets'), Path('apps/landing/public')
mark = Image.open(R / 'zia-mark.png').convert('RGBA')
light = Image.open(R / 'zia-icon-light.png').convert('RGB')
dark = Image.open(R / 'zia-icon-dark.png').convert('RGB')

def trimmed(im, pad=0.04):
    """The beacon cropped to a square around it, with a little breathing room."""
    x0, y0, x1, y1 = im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
    side = int(max(x1 - x0, y1 - y0) * (1 + 2 * pad)); cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    canvas.alpha_composite(im, (side // 2 - cx, side // 2 - cy))
    return canvas

def on_canvas(im, size, fill):
    """im scaled so its longest side is `fill` of a transparent square canvas."""
    t = trimmed(im, 0); k = size * fill / max(t.size)
    t = t.resize((max(1, int(t.width * k)), max(1, int(t.height * k))), Image.LANCZOS)
    c = Image.new('RGBA', (size, size), (0, 0, 0, 0)); c.alpha_composite(t, ((size - t.width) // 2, (size - t.height) // 2)); return c

def rounded(im, size):
    im = im.resize((size, size), Image.LANCZOS).convert('RGBA')
    m = Image.new('L', (size * 4, size * 4), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, size * 4 - 1, size * 4 - 1], size * 4 * 0.225, fill=255)
    im.putalpha(m.resize((size, size), Image.LANCZOS)); return im

logo = trimmed(mark)
MOBILE.mkdir(parents=True, exist_ok=True)
# iOS: opaque full-bleed squares (the system rounds them); tinted = greyscale beacon the system colours
light.save(MOBILE / 'icon.png'); dark.save(MOBILE / 'icon-dark.png')
grey = on_canvas(mark, 1024, 0.8); g = ImageOps.grayscale(grey.convert('RGB')); grey = Image.merge('RGBA', (g, g, g, grey.getchannel('A'))); grey.save(MOBILE / 'icon-tinted.png')
# Android adaptive: beacon inside the 66/108 safe circle over the white glass backdrop; themed icon = one-colour silhouette
on_canvas(mark, 1024, 0.6).save(MOBILE / 'adaptive-foreground.png')
Image.open(R / 'glass-light.png').convert('RGB').save(MOBILE / 'adaptive-background.png')
a = on_canvas(mark, 1024, 0.6).getchannel('A').point(lambda v: 255 if v > 60 else 0)
Image.merge('RGBA', (Image.new('L', a.size, 0),) * 3 + (a,)).save(MOBILE / 'adaptive-monochrome.png')
# splash and in-app logo: the beacon alone, no background
on_canvas(mark, 512, 0.9).save(MOBILE / 'splash-icon.png')
logo.resize((256, 256), Image.LANCZOS).save(MOBILE / 'mark.png')
rounded(light, 96).save(MOBILE / 'favicon.png')
# landing page: nav logo, favicons, home-screen icon
logo.resize((128, 128), Image.LANCZOS).save(LANDING / 'zia-mark.webp', quality=90)
rounded(light, 32).save(LANDING / 'favicon-32.png'); rounded(light, 192).save(LANDING / 'icon-192.png')
light.resize((180, 180), Image.LANCZOS).save(LANDING / 'apple-touch-icon.png')
print('icons built')
