"""The letters on the signs of a station in 3D, white in one picture with a cell for each, and how wide each of them is:

    python3 brand/build_sign_letters.py
"""
import json
import pathlib

from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).parent.parent
HERE = ROOT / "apps/mobile"
FONT = ROOT / "node_modules/@expo-google-fonts/plus-jakarta-sans/700Bold/PlusJakartaSans_700Bold.ttf"
CELL, COLS, SIZE = 48, 21, 34  # SIZE: the font's; a cell has room for accents and tails

if __name__ == "__main__":
    font = ImageFont.truetype(str(FONT), SIZE)
    none = font.getmask("\uffff").getbbox(), font.getlength("\uffff")
    ranges = [(0x20, 0x7f), (0xa1, 0x180), (0x1a0, 0x1b1), (0x1ea0, 0x1efa), (0x2013, 0x2015), (0x2018, 0x201e)]
    chars = [c for a, b in ranges for c in map(chr, range(a, b)) if c != "\xad" and (c == " " or (font.getmask(c).getbbox(), font.getlength(c)) != none)]
    sheet = Image.new("L", (CELL * COLS, CELL * -(-len(chars) // COLS)))
    draw = ImageDraw.Draw(sheet)
    for i, c in enumerate(chars):
        draw.text((i % COLS * CELL + 5, i // COLS * CELL + CELL * .72), c, font=font, fill=255, anchor="ls")
    white = Image.new("L", sheet.size, 255)
    Image.merge("RGBA", (white, white, white, sheet)).save(HERE / "assets/map/sign-letters.webp", quality=80, alpha_quality=90, exact=True)
    (HERE / "src/rails/letters.json").write_text(json.dumps({"cols": COLS, "rows": sheet.height // CELL, "cell": CELL / SIZE, "left": 5 / SIZE, "foot": .28 * CELL / SIZE, "chars": "".join(chars), "wide": [round(font.getlength(c) / SIZE, 3) for c in chars]}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(len(chars), "letters", sheet.size)
