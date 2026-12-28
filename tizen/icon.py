# Draws the icons: a television with its aerial, in Saorview TV's colours.
import os, struct, subprocess, zlib, math

def box(x, y, cx, cy, w, h, r):
    dx, dy = abs(x - cx) - w / 2 + r, abs(y - cy) - h / 2 + r
    return math.hypot(max(dx, 0), max(dy, 0)) + min(max(dx, dy), 0) - r

def line(x, y, ax, ay, bx, by, r):
    px, py, vx, vy = x - ax, y - ay, bx - ax, by - ay
    t = max(0, min(1, (px * vx + py * vy) / (vx * vx + vy * vy)))
    return math.hypot(px - t * vx, py - t * vy) - r

# Shapes on a 512 square, drawn in order.
INK, PINK, WHITE = (20, 14, 23), (249, 139, 208), (255, 255, 255)
SHAPES = [
    (PINK, lambda x, y: line(x, y, 256, 172, 170, 78, 13)),
    (PINK, lambda x, y: line(x, y, 256, 172, 342, 78, 13)),
    (WHITE, lambda x, y: box(x, y, 256, 298, 400, 270, 44)),
    (INK, lambda x, y: box(x, y, 256, 298, 352, 222, 22)),
    # Play.
    (PINK, lambda x, y: max(218 - x, (x - 218) * 0.55 + abs(y - 298) - 58)),
]

def draw(name, width, height, shapes=None, zoom=1, middle=256):
    scale = height / 512 * zoom
    rows = bytearray()
    for j in range(height):
        rows.append(0)
        for i in range(width):
            x, y = (i + 0.5 - width / 2) / scale + 256, (j + 0.5 - height / 2) / scale + middle
            colour = INK
            for c, f in shapes or SHAPES:
                cover = max(0, min(1, 0.5 - f(x, y) * scale))
                if cover:
                    colour = tuple(a + (b - a) * cover for a, b in zip(colour, c))
            rows.extend(int(v + 0.5) for v in colour)
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    with open(name, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
                + chunk(b'IDAT', zlib.compress(bytes(rows), 9)) + chunk(b'IEND', b''))

# The home bar's two switch tiles: an aerial for Saorview, a dish for Freesat.
BLUE = (110, 190, 255)
AERIAL = [(PINK, lambda x, y: line(x, y, 256, 150, 256, 430, 18)),
          (PINK, lambda x, y: line(x, y, 136, 170, 376, 170, 18)),
          (PINK, lambda x, y: line(x, y, 171, 250, 341, 250, 18)),
          (PINK, lambda x, y: line(x, y, 201, 330, 311, 330, 18))]
# A bowl opening up and to the right, its arm and feed, on a stand.
DISH = [(BLUE, lambda x, y: max(math.hypot(x - 256, y - 220) - 150, ((x - 256) - (y - 220)) * 0.7071)),
        (BLUE, lambda x, y: line(x, y, 236, 240, 356, 120, 13)),
        (WHITE, lambda x, y: math.hypot(x - 362, y - 114) - 30),
        (BLUE, lambda x, y: line(x, y, 208, 320, 208, 430, 18)),
        (BLUE, lambda x, y: line(x, y, 140, 434, 276, 434, 18))]

draw('icon.png', 512, 512)
draw('icon_16x9.png', 1920, 1080)

# The home bar's two switch pictures. The TV only takes them from a web address,
# so they are served from this repository (service/service.js).
os.makedirs('tiles', exist_ok=True)
for band, shapes in (('aerial', AERIAL), ('dish', DISH)):
    # As narrow as the TV allows a tile to be, with room around the drawing.
    draw('tile.tmp', 167, 250, shapes, 0.7, 290 if band == 'aerial' else 260)
    subprocess.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '90', 'tile.tmp', '--out', 'tiles/tile_%s.jpg' % band], check=True, capture_output=True)
    # The shape of a programme picture.
    draw('tile.tmp', 456, 257, shapes, 0.8, 290 if band == 'aerial' else 260)
    subprocess.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '90', 'tile.tmp', '--out', 'tiles/wide_%s.jpg' % band], check=True, capture_output=True)
os.remove('tile.tmp')
