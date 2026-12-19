"""Plain backdrop behind the frosted glass panel: one colour, a soft vertical gradient and a gentle glow.
Usage: python3 brand/blender/backdrop.py   (writes brand/renders/glass-light.png and glass-dark.png)"""
import numpy as np
from PIL import Image

def plain(name, top, bot, glow, ga, S=1024):
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
    img = np.array(top, np.float32) * (1 - y[..., None]) + np.array(bot, np.float32) * y[..., None]
    r = np.sqrt((x - 0.5) ** 2 + (y - 0.42) ** 2); a = (np.exp(-(r / 0.28) ** 2) * ga)[..., None]
    img = img * (1 - a) + np.array(glow, np.float32) * a
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(name)

plain('brand/renders/glass-light.png', (250, 250, 252), (226, 228, 236), (255, 255, 255), 0.6)
plain('brand/renders/glass-dark.png', (32, 36, 64), (12, 13, 24), (90, 100, 170), 0.4)
