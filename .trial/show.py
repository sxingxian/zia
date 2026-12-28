import glob, base64
from PIL import Image
fs = sorted(glob.glob('*.png')); print(fs)
o = Image.new('RGB', (324 * 4, 720))
for i, f in enumerate(fs): o.paste(Image.open(f).convert('RGB').resize((324, 720)), (i * 324, 0))
o.save('o.jpg', quality=70)
s = base64.b64encode(open('o.jpg', 'rb').read()).decode()
for i in range(0, len(s), 4000): print('IMG:' + s[i:i + 4000])
