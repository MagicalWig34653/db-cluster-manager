# Contact sheets: per page one image per state (widths x themes), so a reviewer sees each cell.
import glob, os, re
from PIL import Image, ImageDraw, ImageFont
os.makedirs('hig-out/sheets', exist_ok=True)
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 20)
names = sorted({os.path.basename(p).split('--')[0] for p in glob.glob('hig-out/shots/*.png')})

def sheet(paths, out, cols, maxh=1800):
    cells = []
    for p in paths:
        im = Image.open(p).convert('RGB')
        if im.height > maxh:
            im = im.crop((0, 0, im.width, maxh))
        cell = Image.new('RGB', (im.width, im.height + 30), (255, 0, 120))
        cell.paste(im, (0, 30))
        ImageDraw.Draw(cell).text((6, 3), os.path.basename(p)[:-4], fill='white', font=font)
        cells.append(cell)
    if not cells:
        return
    rows = [cells[i:i + cols] for i in range(0, len(cells), cols)]
    w = max(sum(c.width for c in r) + 12 * (len(r) - 1) for r in rows)
    h = sum(max(c.height for c in r) for r in rows) + 12 * (len(rows) - 1)
    img = Image.new('RGB', (w, h), (128, 128, 128))
    y = 0
    for r in rows:
        x = 0
        for c in r:
            img.paste(c, (x, y))
            x += c.width + 12
        y += max(c.height for c in r) + 12
    img.save(out, quality=82)

for n in names:
    for st in ('full', 'empty', 'loading', 'error'):
        sheet([p for s in ('phone', 'tablet', 'desktop') for t in ('light', 'dark')
               if os.path.exists(p := f'hig-out/shots/{n}--{s}-{t}-{st}.png')], f'hig-out/sheets/{n}--{st}.jpg', 2 if st != 'full' else 2)
    sheet(sorted(glob.glob(f'hig-out/shots/{n}--*-action*.png')), f'hig-out/sheets/{n}--actions.jpg', 4)
