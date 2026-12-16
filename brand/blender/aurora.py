# Futuristic aurora sky for the app icon: deep sky, glowing curtains, a few stars, soft ground glow
import numpy as np, sys
from PIL import Image, ImageFilter
def aurora(path, top, bot, bands, stars=True, seed=7, S=1024):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
    img = (np.array(top, np.float32)[None, None] * (1 - y[..., None]) + np.array(bot, np.float32)[None, None] * y[..., None])
    for (col, base, amp, freq, phase, width, strength) in bands:
        centre = base + 0.35 * (x - 0.5) * (1 if phase < 2.5 else -1) + amp * np.sin(x * freq * np.pi * 2 + phase)
        d = (y - centre)
        # ribbon: glowing core, a long soft veil above it, quick fade below, fine shimmer streaks
        curtain = np.where(d < 0, np.exp(-(d / width) ** 2), np.exp(-(d / (width * 0.35)) ** 2))
        rays = 0.9 + 0.1 * np.sin(x * 131 + phase * 7 + y * 9) * np.sin(x * 37 + phase)
        a = np.clip(curtain * rays * strength, 0, 1)[..., None]
        img = img * (1 - a) + np.array(col, np.float32)[None, None] * a + np.array(col, np.float32)[None, None] * a * 0.25
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    glow = im.filter(ImageFilter.GaussianBlur(28)); im = Image.blend(im, glow, 0.45)
    if stars:
        px = im.load()
        for _ in range(70):
            sx, sy = rng.integers(0, S), rng.integers(0, int(S * 0.45)); b = int(rng.integers(150, 255))
            for dx, dy in [(0, 0), (1, 0), (0, 1), (1, 1)]:
                px[min(S-1, sx+dx), min(S-1, sy+dy)] = (b, b, b)
    im.save(path)
dark = [((61, 255, 176), 0.46, 0.06, 0.8, 0.3, 0.13, 0.95), ((61, 242, 255), 0.56, 0.05, 1.1, 2.0, 0.08, 0.7), ((176, 107, 255), 0.36, 0.05, 0.6, 4.0, 0.12, 0.8), ((255, 79, 216), 0.68, 0.04, 0.9, 3.0, 0.07, 0.5)]
aurora('aurora-dark.png', (8, 10, 30), (24, 10, 48), dark)
aurora('aurora-light.png', (22, 40, 110), (70, 40, 140), [(c, b + 0.02, a, f, p, w * 1.2, s) for (c, b, a, f, p, w, s) in dark], stars=True)
