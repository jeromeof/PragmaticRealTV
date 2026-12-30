# Draws the icons: SAOR over VIEW, with an aerial lying between them.
import os, struct, subprocess, zlib, math

def box(x, y, cx, cy, w, h, r):
    dx, dy = abs(x - cx) - w / 2 + r, abs(y - cy) - h / 2 + r
    return math.hypot(max(dx, 0), max(dy, 0)) + min(max(dx, dy), 0) - r

def line(x, y, ax, ay, bx, by, r):
    px, py, vx, vy = x - ax, y - ay, bx - ax, by - ay
    t = max(0, min(1, (px * vx + py * vy) / (vx * vx + vy * vy or 1)))
    return math.hypot(px - t * vx, py - t * vy) - r

# Shapes on a 512 square, drawn in order.
INK, PINK, WHITE = (20, 14, 23), (249, 139, 208), (255, 255, 255)
RED, GREY = (196, 22, 48), (128, 130, 134)

def oval(cx, cy, rx, ry, a, b, n=14):
    return [(cx + rx * math.cos(math.radians(a + (b - a) * k / n)), cy + ry * math.sin(math.radians(a + (b - a) * k / n))) for k in range(n + 1)]

# Each letter is strokes through points in a box 80 wide and 120 tall.
LETTERS = {
    'S': [oval(40, 31, 32, 31, -25, -270) + oval(40, 89, 34, 31, -90, 155)],
    'A': [[(2, 120), (40, 0), (78, 120)], [(19, 80), (61, 80)]],
    'O': [oval(40, 60, 39, 60, 0, 360, 36)],
    'R': [[(8, 120), (8, 0), (42, 0)] + oval(42, 33, 30, 33, -90, 90) + [(8, 66)], [(38, 66), (76, 120)]],
    'V': [[(2, 0), (40, 120), (78, 0)]],
    'I': [[(40, 0), (40, 120)]],
    'E': [[(70, 0), (10, 0), (10, 120), (70, 120)], [(10, 58), (58, 58)]],
    'W': [[(0, 0), (20, 120), (40, 24), (60, 120), (80, 0)]],
}

def stroke(colour, a, b, r):
    return (colour, lambda x, y: line(x, y, a[0], a[1], b[0], b[1], r))

def lines_of(colour, points, r):
    return [stroke(colour, a, b, r) for a, b in zip(points, points[1:])]

# Letters side by side, each given its own width.
def word(text, colour, left, top, size, weight=13):
    out, x = [], left
    for c in text:
        narrow = c == 'I'
        shift = -24 if narrow else 0
        for part in LETTERS[c]:
            out += lines_of(colour, [(x + (px + shift) * size, top + py * size) for px, py in part], weight * size)
        x += (62 if narrow else 112 if c == 'W' else 108) * size
    return out

# A signal spreading up and to the right: a red arc with a tick at its foot, and
# two grey ones inside it.
def signal(cx, cy, size):
    out = []
    for radius, colour in ((150, RED), (108, GREY), (66, GREY)):
        out += lines_of(colour, oval(cx, cy, radius * size, radius * size, 180, 270, 24), 14 * size)
    out += lines_of(RED, [(cx - 182 * size, cy - 30 * size), (cx - 150 * size, cy + 6 * size), (cx - 114 * size, cy - 28 * size)], 14 * size)
    return out

# Stacked for the square, in one line for the wide tile.
SQUARE = signal(316, 204, 1.0) + word('SAOR', RED, 50, 240, 0.98, 14) + word('VIEW', GREY, 60, 384, 0.92, 13)
WIDE_ICON = signal(-24, 300, 0.78) + word('SAOR', RED, 16, 214, 0.72, 15) + word('VIEW', GREY, 328, 214, 0.72, 13)
SHAPES = SQUARE

def draw(name, width, height, shapes=None, zoom=1, middle=256, paper=INK, centre=256):
    scale = height / 512 * zoom
    rows = bytearray()
    for j in range(height):
        rows.append(0)
        for i in range(width):
            x, y = (i + 0.5 - width / 2) / scale + centre, (j + 0.5 - height / 2) / scale + middle
            colour = paper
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

draw('icon.png', 512, 512, paper=WHITE)
draw('icon_16x9.png', 1920, 1080, WIDE_ICON, 0.98, 242, WHITE, 208)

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
