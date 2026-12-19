#!/usr/bin/env python3
"""Draws the FlockSim icon: a murmuration curling across a dusk sky.

Writes public/icon.svg (the favicon) and public/apple-touch-icon.png and
public/icon-512.png. The PNGs are drawn here too, so no image tools are needed.
Run from the repo root:  python3 scripts/icon.py
"""

import math
import random
import struct
import zlib
from pathlib import Path

SIZE = 512
SKY = [(0.0, (0x5d, 0x79, 0xa8)), (0.55, (0xa9, 0xb4, 0xc6)), (1.0, (0xf3, 0xc0, 0x96))]
BIRD = (0x2a, 0x26, 0x30)

# The flock is a few streams of birds, each a spine of (x, y, half-width)
# points: a broad ribbon rising from lower left to upper right in an S, which
# pinches where it twists.
STREAMS = [
    (2300, [
        (60, 392, 28), (116, 376, 52), (176, 352, 62), (232, 322, 46), (276, 288, 26),
        (318, 256, 30), (362, 232, 48), (408, 220, 46), (452, 214, 24),
    ]),
]
# A few birds in front of the flock, close enough to see their wings:
# (x, y, wingspan, wing beat from -1 (down) to 1 (up)).
FOREGROUND = [(388, 102, 66, 0.8), (450, 142, 42, 0.1), (330, 142, 34, -0.5)]


def catmull(p0, p1, p2, p3, t):
    t2, t3 = t * t, t * t * t
    return tuple(
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
        for a, b, c, d in zip(p0, p1, p2, p3)
    )


def sample_spine(spine, steps=40):
    pts = [spine[0]] + spine + [spine[-1]]
    out = []
    for i in range(len(spine) - 1):
        for s in range(steps):
            out.append(catmull(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], s / steps))
    out.append(spine[-1])
    return out


def stream_dots(rng, count, spine):
    spine = sample_spine(spine)
    # Pick spine points in proportion to their width, so the flock is about
    # equally dense everywhere, then scatter each bird across the spine.
    weights = [w for _, _, w in spine]
    dots = []
    for _ in range(count):
        i = rng.choices(range(len(spine)), weights)[0]
        x, y, w = spine[i]
        a, b = spine[max(i - 1, 0)], spine[min(i + 1, len(spine) - 1)]
        tx, ty = b[0] - a[0], b[1] - a[1]
        n = math.hypot(tx, ty) or 1
        nx, ny = -ty / n, tx / n
        across = rng.gauss(0, 0.42) * w
        along = rng.gauss(0, 0.25) * w * 0.4
        r = rng.uniform(2.2, 3.4) * (1 - 0.35 * min(1, abs(across) / w))
        dots.append((x + nx * across + tx / n * along, y + ny * across + ty / n * along, r))
    return dots


def bird_dots(x, y, span, beat):
    # A gull-wing chevron drawn as a chain of dots, so the SVG and the PNGs
    # can share one list: each wing bows from the body out to its tip.
    dots = []
    half = span / 2
    for side in (-1, 1):
        for k in range(26):
            t = k / 25
            px = x + side * half * t
            py = y - beat * half * 0.55 * t + half * 0.35 * math.sin(math.pi * t) * -1
            dots.append((px, py, 3.6 * (1 - 0.45 * t)))
    return dots


def make_dots():
    rng = random.Random(1986)
    dots = []
    for count, spine in STREAMS:
        dots += stream_dots(rng, count, spine)
    # Strays around the flock: the same streams, spread wider, with smaller birds.
    for count, spine in STREAMS:
        wide = [(x, y, w * 2.2) for x, y, w in spine]
        dots += [(x, y, r * 0.7) for x, y, r in stream_dots(rng, count // 40, wide)]
    for bird in FOREGROUND:
        dots += bird_dots(*bird)
    return dots


def sky_at(v):
    for (a, ca), (b, cb) in zip(SKY, SKY[1:]):
        if v <= b:
            t = (v - a) / (b - a)
            t = t * t * (3 - 2 * t)
            return tuple(ca[k] + (cb[k] - ca[k]) * t for k in range(3))
    return SKY[-1][1]


def write_svg(path, dots):
    stops = ''.join(
        f'<stop offset="{o}" stop-color="#{c[0]:02x}{c[1]:02x}{c[2]:02x}"/>' for o, c in SKY
    )
    circles = ''.join(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}"/>' for x, y, r in dots)
    bird = '#%02x%02x%02x' % BIRD
    path.write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SIZE} {SIZE}">'
        f'<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">{stops}</linearGradient></defs>'
        f'<rect width="{SIZE}" height="{SIZE}" rx="112" fill="url(#sky)"/>'
        f'<g fill="{bird}" fill-opacity="0.85">{circles}</g></svg>\n'
    )


def write_png(path, dots, size):
    k = size / SIZE
    ss = 3  # supersampling per axis
    cov = [[0.0] * size for _ in range(size)]
    for x, y, r in dots:
        x, y, r = x * k, y * k, max(r * k, 0.6)
        for py in range(max(0, int(y - r - 1)), min(size, int(y + r + 2))):
            for px in range(max(0, int(x - r - 1)), min(size, int(x + r + 2))):
                hit = 0
                for sy in range(ss):
                    for sx in range(ss):
                        dx = px + (sx + 0.5) / ss - x
                        dy = py + (sy + 0.5) / ss - y
                        hit += dx * dx + dy * dy <= r * r
                if hit:
                    a = 0.85 * hit / (ss * ss)
                    cov[py][px] = 1 - (1 - cov[py][px]) * (1 - a)
    rows = bytearray()
    for py in range(size):
        rows.append(0)
        sky = sky_at((py + 0.5) / size)
        for px in range(size):
            a = cov[py][px]
            rows.extend(round(sky[c] * (1 - a) + BIRD[c] * a) for c in range(3))

    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))

    path.write_bytes(
        b'\x89PNG\r\n\x1a\n'
        + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0))
        + chunk(b'IDAT', zlib.compress(bytes(rows), 9))
        + chunk(b'IEND', b'')
    )


if __name__ == '__main__':
    out = Path('public')
    out.mkdir(exist_ok=True)
    dots = make_dots()
    write_svg(out / 'icon.svg', dots)
    write_png(out / 'apple-touch-icon.png', dots, 180)
    write_png(out / 'icon-512.png', dots, 512)
