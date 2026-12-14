"""Generate simple PNG app icons (no external deps)."""
import math
import struct
import zlib
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
BG = (15, 118, 110)
FG = (255, 255, 255)


def png(w, h, px):
    raw = b"".join(b"\x00" + bytes(px[y * w * 3:(y + 1) * w * 3]) for y in range(h))
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def icon(n, maskable=False):
    px = bytearray()
    c = n / 2
    scale = 0.8 if maskable else 1.0
    r_out, r_in = 0.34 * n * scale, 0.27 * n * scale
    # play triangle
    s = 0.2 * n * scale
    tri = [(c - s * 0.55, c - s), (c - s * 0.55, c + s), (c + s, c)]

    def in_tri(x, y):
        (x1, y1), (x2, y2), (x3, y3) = tri
        d = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3)
        a = ((y2 - y3) * (x - x3) + (x3 - x2) * (y - y3)) / d
        b = ((y3 - y1) * (x - x3) + (x1 - x3) * (y - y3)) / d
        return a >= 0 and b >= 0 and a + b <= 1

    for y in range(n):
        for x in range(n):
            # 2x2 supersampling for smoother edges
            hits = 0
            for oy in (0.25, 0.75):
                for ox in (0.25, 0.75):
                    fx, fy = x + ox, y + oy
                    d = math.hypot(fx - c, fy - c)
                    if r_in <= d <= r_out or in_tri(fx, fy):
                        hits += 1
            t = hits / 4
            px += bytes(int(BG[i] * (1 - t) + FG[i] * t) for i in range(3))
    return png(n, n, px)


OUT.mkdir(parents=True, exist_ok=True)
(OUT / "icon-192.png").write_bytes(icon(192))
(OUT / "icon-512.png").write_bytes(icon(512))
(OUT / "maskable-512.png").write_bytes(icon(512, True))
(OUT / "apple-touch-icon.png").write_bytes(icon(180))
print("icons ok")
