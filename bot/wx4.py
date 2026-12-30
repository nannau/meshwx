"""WX4: one text format for any weather map, made for MeshCore messages.

A code is a variable number (see variables.json), 1 to 16 evenly spaced times, a grid and
whole-number steps. Like a puzzle, every message holds one piece of the map, for all of its
times, and works without the others. Each time is written fresh or as changes from the time
before, whichever is shorter. Nothing is lost: the numbers come back exactly.
Every message is at most 130 characters.
Maps cover 48.0-49.4 N, 125.0-122.2 W, north row first. Needs numpy.
"""
import base64
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

VARS = {int(k): v for k, v in json.loads(Path(__file__).with_name("variables.json").read_text("utf-8")).items()}
# Grids 0 and 1: 96x72 latitude/longitude cells, and every 2nd of them (radar). Grids 2 to 5: HRDPS's own rotated
# 2.5 km cells, all of them and every 2nd, 4th and 8th. Grid 6: ECMWF's 0.25 degree open-data cells, from 49.25 N, 125 W. A code only ever holds values of whole cells, never blends.
GRIDS = [(96, 72), (48, 36), (90, 73), (45, 37), (23, 19), (12, 10), (12, 6)]       # columns, rows
APART = [1, 2, 1, 2, 4, 8, 1]
EPOCH_MIN = int(datetime(2026, 1, 1, tzinfo=timezone.utc).timestamp()) // 60
EVERY = [10, 20, 30, 60, 120, 180, 360, 720, 1440]              # minutes between times
MAX_BYTES, SEEN = 94, 255                                       # lead 255 = observed, not forecast


# --- HRDPS's grid, as cell numbers from the map's north-west corner
_D, _X, _Y, _P, _L = .0225, 7693.284, -178.779, math.radians(36.0885), 65.305


def to_cell(lat, lon):
    a, b = math.radians(lat), math.radians(lon - _L)
    y = math.asin(math.sin(a) * math.sin(_P) + math.cos(a) * math.cos(_P) * math.cos(b))
    x = math.atan2(math.cos(a) * math.sin(b), math.cos(a) * math.sin(_P) * math.cos(b) - math.sin(a) * math.cos(_P))
    return round(math.degrees(x) / _D - _X), round(_Y - math.degrees(y) / _D)


def from_cell(i, j):
    a, b = math.radians((_Y - j) * _D), math.radians((_X + i) * _D)
    lat = math.asin(math.sin(a) * math.sin(_P) - math.cos(a) * math.cos(_P) * math.cos(b))
    lon = math.atan2(math.cos(a) * math.sin(b), math.cos(a) * math.sin(_P) * math.cos(b) + math.sin(a) * math.cos(_P))
    return math.degrees(lat), (math.degrees(lon) + _L + 180) % 360 - 180


class _Model:
    def __init__(self, p=None, c=None):
        self.p, self.c = p or [2048] * 160, c or [2] * 160

    def learn(self, k, b):
        p, c = self.p[k], self.c[k]
        step = 2 * (p if b else 4096 - p) // (2 * c + 3)
        self.p[k] = max(24, min(4072, p - step if b else p + step))
        if c < 30:
            self.c[k] = c + 1


class _Coder(_Model):
    """Adaptive binary range coder."""

    def __init__(self):
        super().__init__()
        self.lo, self.rng, self.cache, self.pending, self.out = 0, 0xFFFFFFFF, 0, 1, bytearray()

    def _shift(self):
        if self.lo < 0xFF000000 or self.lo > 0xFFFFFFFF:
            k = self.lo >> 32
            self.out.append(self.cache + k & 255)
            self.out.extend(bytes([255 + k & 255]) * (self.pending - 1))
            self.pending, self.cache = 0, self.lo >> 24 & 255
        self.pending += 1
        self.lo = (self.lo & 0xFFFFFF) << 8

    def bit(self, k, b):
        q = (self.rng >> 12) * self.p[k]
        if b:
            self.lo += q
            self.rng -= q
        else:
            self.rng = q
        self.learn(k, b)
        while self.rng < 1 << 24:
            self.rng <<= 8
            self._shift()

    def end(self):
        for _ in range(5):
            self._shift()
        return bytes(self.out[1:]).rstrip(b"\0")


SIZE = [math.floor(-math.log2((i + .5) / 256) * 16 + .5) for i in range(256)]


class _Sizer(_Model):
    """Counts the size (1/16 bits) of writing something, without writing it."""

    def __init__(self, like=None):
        super().__init__(like and like.p[:], like and like.c[:])
        self.n = 0

    def bit(self, k, b):
        self.n += SIZE[(4096 - self.p[k] if b else self.p[k]) >> 4]
        self.learn(k, b)


def _cells(e, a, z, nx, how, cost=None):
    """One map of a piece, given the map before it (zeros for the first).
    how: 0 fresh, from its neighbours; 1 changes, from neighbouring changes; 2 changes, as they are; 3 same as before."""
    if how == 3:
        return
    o, b = (64, [x - y for x, y in zip(a, z)]) if how else (0, a)
    for k, x in enumerate(a):
        i, was = k % nx, e.n if cost else 0
        w = b[k - 1] if i else (b[k - nx] if k >= nx else 0)
        n = b[k - nx] if k >= nx else w
        nw = b[k - nx - 1] if i and k >= nx else n
        ne = b[k - nx + 1] if k >= nx and i < nx - 1 else n
        g = max(min(w, n), min(max(w, n), w + n - nw))
        p = max(0, z[k] + (g if how == 1 else 0)) if how else g
        q = abs(w - nw) + abs(n - nw) + abs(ne - n)
        t = 3 if q > 3 else 2 if q > 1 else q
        c, d = t * 2 + (0 if p else 1), x - p
        e.bit(o + c, d != 0)
        if d:
            if p:
                e.bit(o + 16 + c, d < 0)
            for h in range(1, 255):
                e.bit(o + 32 + t * 8 + min(h - 1, 7), abs(d) > h)
                if abs(d) <= h:
                    break
        if cost:
            cost[k] += e.n - was


def _dirs(e, a, z, nx, how, cost=None):
    for k, x in enumerate(a):
        i, was = k % nx, e.n if cost else 0
        if how:
            p = z[k]
            c = 130 + int(i > 0 and a[k - 1] != z[k - 1]) + int(k >= nx and a[k - nx] != z[k - nx])
        else:
            p = a[k - 1] if i else (a[k - nx] if k >= nx else 0)
            c = 128 + int(k >= nx and a[k - nx] != p)
        d = (x - p + 8) % 16 - 8
        e.bit(c, d != 0)
        if d:
            e.bit(133 + how, d < 0)
            for h in range(1, 8):
                e.bit(136 + h, abs(d) > h)
                if abs(d) <= h:
                    break
        if cost:
            cost[k] += e.n - was


def _best(e, ways, write, *args):
    sizes = []
    for h in ways:
        t = _Sizer(e)
        write(t, *args, h)
        sizes.append((t.n, h))
    return min(sizes)[1]


def _write(e, maps, dirs, nx, cost=None):
    """All the times of one piece, each whichever way is shortest."""
    zero = [0] * len(maps[0])
    for k, a in enumerate(maps):
        z = maps[k - 1] if k else zero
        h = 3 if a == z else _best(e, (0, 1, 2), _cells, a, z, nx)
        e.bit(150, h > 1)
        e.bit(152 if h > 1 else 151, h % 2 == 1)
        _cells(e, a, z, nx, h, cost)
        if dirs:
            y = dirs[k - 1] if k else zero
            h = _best(e, (0, 1), _dirs, dirs[k], y, nx)
            e.bit(153, h == 1)
            _dirs(e, dirs[k], y, nx, h, cost)


def _split(cost, r, n):
    """Cut a piece into n with about equal work, always across its longer side."""
    if n == 1:
        return [r]
    x, y, w, h = r
    wide, a = w >= h, n >> 1
    if max(w, h) < 2:
        return None
    line = cost[y:y + h, x:x + w].sum(0 if wide else 1).tolist()
    total, left, best = sum(line), 0, None
    for c in range(1, len(line)):
        left += line[c - 1]
        m = max(left * (n - a), (total - left) * a)
        if best is None or m < best[0]:
            best = m, c
    c = best[1]
    p = _split(cost, (x, y, c, h) if wide else (x, y, w, c), a)
    q = _split(cost, (x + c, y, w - c, h) if wide else (x, y + c, w, h - c), n - a)
    return p and q and p + q


def _pair(x, w, n):
    return sum(n - i for i in range(x)) + w - 1


def piece(g, k):
    """The columns and rows (x, y, width, height) that a message's piece number stands for."""
    def pair(k, n):
        x = 0
        while k >= n - x:
            k -= n - x
            x += 1
        return x, k + 1
    (nx, ny), rows = GRIDS[g], GRIDS[g][1] * (GRIDS[g][1] + 1) // 2
    (x, w), (y, h) = pair(k // rows, nx), pair(k % rows, ny)
    return x, y, w, h


def _text(h):
    c = 0xFFFF
    for b in h:
        c ^= b << 8
        for _ in range(8):
            c = (c << 1 ^ 0x1021) & 0xFFFF if c & 0x8000 else c << 1 & 0xFFFF
    return "WX4." + base64.urlsafe_b64encode(bytes(h) + c.to_bytes(2, "big")).decode().rstrip("=")


def to_idx(var, values):
    v = VARS[var]
    x = np.asarray(values, float)
    if not np.isfinite(x).all():
        raise ValueError("map has missing values")
    if "steps" in v:
        return np.maximum(0, np.searchsorted(np.array(v["steps"]), x + 1e-9, side="right") - 1)
    return np.floor(x / v["step"] + .5).astype(int)


def encode_idx(var, minute, lead, idx, from_16=None, move=None, every=10, most=15, grid=None, at=(0, 0)):
    """Encode steps: idx is times x rows x columns (or one map). None if it needs more than `most` messages.
    minute and lead (hours, or SEEN) are for the first time; `every` is minutes between times.
    For part of a grid, give the grid number and `at`, the column and row of its north-west cell."""
    idx = np.asarray(idx, int)
    idx = idx if idx.ndim == 3 else idx[None]
    d = None if from_16 is None else np.asarray(from_16, int).reshape(idx.shape)
    ny, nx = idx.shape[1:]
    g, a = GRIDS.index((nx, ny)) if grid is None else grid, idx - idx.min()
    gx, gy = GRIDS[g]
    big = gx * (gx + 1) * gy * (gy + 1) // 4 > 65536
    room = MAX_BYTES - (14 if big else 13) - (2 if move else 0)
    e, cost = _Sizer(), [0] * (nx * ny)
    _write(e, a.reshape(len(a), -1).tolist(), None if d is None else d.reshape(len(d), -1).tolist(), nx, cost)
    cost = np.array(cost).reshape(ny, nx)
    extra = [min(255, int(move[0] + .5)), int(move[1] * 256 / 360 + .5) & 255] if move else []
    t = (minute - EPOCH_MIN) // 10 << 4 | len(idx) - 1
    flags = (at[0] + 3 * at[1] + 5 * nx + 7 * ny & 7) << 5 | (16 if move else 0) | (0 if d is None else 8) | g
    for n in range(max(1, e.n // 128 // room), most + 1):
        pieces, out = _split(cost, (0, 0, nx, ny), n), []
        if not pieces:
            return None
        for x, y, w, h in pieces:
            p = idx[:, y:y + h, x:x + w].reshape(len(idx), -1)
            low, c = int(p.min()), _Coder()
            _write(c, (p - low).tolist(), None if d is None else d[:, y:y + h, x:x + w].reshape(len(d), -1).tolist(), w)
            data = c.end()
            if len(data) > room:
                break
            k = _pair(at[0] + x, w, gx) * (gy * (gy + 1) // 2) + _pair(at[1] + y, h, gy)
            out.append(_text([var, *(t & 0xFFFFFF).to_bytes(3, "big"), EVERY.index(every) << 4 | n, flags, min(int(lead), 255),
                              *k.to_bytes(3 if big else 2, "big"), low >> 8 & 255, low & 255, *extra, *data]))
        if len(out) == n:
            return out
    return None


def to_16(degrees):
    return np.floor(np.asarray(degrees, float) / 22.5 + .5).astype(int) % 16


def define(var, key, name, unit, step):
    """One message that teaches viewers a variable they don't have. step like 0.5 or 10."""
    e = 0
    while step * 10 ** -e != round(step * 10 ** -e) and e > -6:
        e -= 1
    return _text([0, var, *(round(step * 10 ** -e) & 0xFFFF).to_bytes(2, "big"), e & 255, *f"{key}|{name}|{unit}".encode()])
