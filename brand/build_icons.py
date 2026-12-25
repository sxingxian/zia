"""Builds every Zia icon from the Blender renders in brand/renders/.

The mark is three stacked stones (a trail cairn), rendered in Cycles by brand/blender/marks.py:
  stones-light.png / stones-dark.png  1024, transparent, lit for light and dark backgrounds
  glass-light.png / glass-dark.png    app icon backdrops (brand/blender/backdrop.py): white and night frosted glass
  map-beacon.png                      the map marker (marks.py beacon), not an app icon
Render:  python brand/blender/marks.py cairn light brand/renders/stones-light.png 1024 96   (and dark)
Run from the repo root: python3 brand/build_icons.py   (needs Pillow; dev-only)
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps, ImageFilter, ImageChops

R = Path('brand/renders')
MOBILE, LANDING = Path('apps/mobile/assets'), Path('apps/landing/public')

def trimmed(im):
    """The stones cropped with breathing room; the ground shadow fades out before the crop edge."""
    x0, y0, x1, y1 = im.getchannel('A').point(lambda a: 255 if a > 230 else 0).getbbox(); p = int((x1 - x0) * 0.12)
    c = im.crop((x0 - p, y0 - p, x1 + p, y1 + p)); w, h = c.size
    f = Image.new('L', (w, h), 0); ImageDraw.Draw(f).rounded_rectangle([p * 0.5, p * 0.5, w - p * 0.5, h - p * 0.5], p, fill=255)
    c.putalpha(ImageChops.multiply(c.getchannel('A'), f.filter(ImageFilter.GaussianBlur(p * 0.35))))
    side = max(w, h); sq = Image.new('RGBA', (side, side), (0, 0, 0, 0)); sq.alpha_composite(c, ((side - w) // 2, (side - h) // 2))
    return sq

mark = trimmed(Image.open(R / 'stones-light.png').convert('RGBA'))
mark_dark = trimmed(Image.open(R / 'stones-dark.png').convert('RGBA'))

def on_canvas(im, size, fill):
    """im scaled to `fill` of a transparent square canvas."""
    t = im.resize((int(size * fill),) * 2, Image.LANCZOS)
    c = Image.new('RGBA', (size, size), (0, 0, 0, 0)); c.alpha_composite(t, ((size - t.width) // 2,) * 2); return c

def icon(m, backdrop):
    bg = Image.open(R / backdrop).convert('RGBA').resize((1024, 1024), Image.LANCZOS)
    bg.alpha_composite(on_canvas(m, 1024, 0.74)); return bg.convert('RGB')

light, dark = icon(mark, 'glass-light.png'), icon(mark_dark, 'glass-dark.png')

def rounded(im, size):
    im = im.resize((size, size), Image.LANCZOS).convert('RGBA')
    m = Image.new('L', (size * 4, size * 4), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, size * 4 - 1, size * 4 - 1], size * 4 * 0.225, fill=255)
    im.putalpha(m.resize((size, size), Image.LANCZOS)); return im

logo = mark
MOBILE.mkdir(parents=True, exist_ok=True)
# iOS: opaque full-bleed squares (the system rounds them); tinted = greyscale stones the system colours
light.save(MOBILE / 'icon.png'); dark.save(MOBILE / 'icon-dark.png')
grey = on_canvas(mark, 1024, 0.8); g = ImageOps.grayscale(grey.convert('RGB')); grey = Image.merge('RGBA', (g, g, g, grey.getchannel('A'))); grey.save(MOBILE / 'icon-tinted.png')
# Android adaptive: stones inside the 66/108 safe circle over the white glass backdrop; themed icon = one-colour silhouette
on_canvas(mark, 1024, 0.6).save(MOBILE / 'adaptive-foreground.png')
Image.open(R / 'glass-light.png').convert('RGB').save(MOBILE / 'adaptive-background.png')
a = on_canvas(mark, 1024, 0.6).getchannel('A').point(lambda v: 255 if v > 60 else 0)
Image.merge('RGBA', (Image.new('L', a.size, 0),) * 3 + (a,)).save(MOBILE / 'adaptive-monochrome.png')
# the Android notice while Zia shares in the background: white stones on nothing, as Android wants it
n = on_canvas(mark, 1024, 1.0).getchannel('A').point(lambda v: 255 if v > 60 else 0).resize((96, 96), Image.LANCZOS)
Image.merge('RGBA', (Image.new('L', n.size, 255),) * 3 + (n,)).save(MOBILE / 'notice.png')
# splash and in-app logo: the stones alone, no background
on_canvas(mark, 512, 0.9).save(MOBILE / 'splash-icon.png')
logo.resize((256, 256), Image.LANCZOS).save(MOBILE / 'mark.png')
rounded(light, 96).save(MOBILE / 'favicon.png')
# landing page: nav logo, favicons, home-screen icon
logo.resize((128, 128), Image.LANCZOS).save(LANDING / 'zia-mark.webp', quality=90)
rounded(light, 32).save(LANDING / 'favicon-32.png'); rounded(light, 192).save(LANDING / 'icon-192.png')
light.resize((180, 180), Image.LANCZOS).save(LANDING / 'apple-touch-icon.png')
print('icons built')
